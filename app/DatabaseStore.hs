module DatabaseStore
  ( newDatabaseStore
  ) where

import WalletStore (AppStore(..))
import WalletTypes
import UserTypes
import Control.Concurrent.MVar (newMVar, withMVar)
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.ByteString.Char8 as BS
import Database.PostgreSQL.Simple
import Data.Time.Clock (getCurrentTime)
import Data.Time.Format (formatTime, defaultTimeLocale)

-- ---------------------------------------------------------------------------
-- Row parsers
-- ---------------------------------------------------------------------------

rowToUser :: (Text, Text, Maybe Text, Text, Maybe Text, Bool) -> User
rowToUser (uid, em, un, ph, ts, te) =
  User uid em un ph ts te

rowToWallet :: (Text, Text, Text, Text, Text, Text, Bool, Maybe Text) -> StoredWallet
rowToWallet (wid, uid, lbl, addr, cat, tags, wo, ek) =
  StoredWallet
    { swPublic = Wallet
        { wId        = wid
        , wUserId    = uid
        , wLabel     = lbl
        , wAddress   = addr
        , wCreatedAt = cat
        , wTags      = filter (not . T.null) (T.splitOn "," tags)
        , wWatchOnly = wo
        }
    , swEncryptedKey = ek
    }

rowToContact :: (Text, Text, Text, Text) -> Contact
rowToContact (cid, cuid, nm, addr) = Contact cid cuid nm addr

rowToNote :: (Text, Text, Text, Text) -> TxNote
rowToNote (nid, nuid, ntx, nc) = TxNote nid nuid ntx nc

-- ---------------------------------------------------------------------------
-- Store constructor
-- ---------------------------------------------------------------------------

newDatabaseStore :: String -> IO AppStore
newDatabaseStore connStr = do
  conn <- connectPostgreSQL (BS.pack connStr)
  _ <- execute_ conn
    "CREATE TABLE IF NOT EXISTS users (\
    \id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, username TEXT, \
    \password_hash TEXT NOT NULL, totp_secret TEXT, totp_enabled BOOLEAN NOT NULL DEFAULT FALSE)"
  _ <- execute_ conn
    "CREATE TABLE IF NOT EXISTS wallets (\
    \id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL, \
    \address TEXT NOT NULL, created_at TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '', \
    \watch_only BOOLEAN NOT NULL DEFAULT FALSE, encrypted_key TEXT)"
  _ <- execute_ conn
    "CREATE TABLE IF NOT EXISTS contacts (\
    \id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, address TEXT NOT NULL)"
  _ <- execute_ conn
    "CREATE TABLE IF NOT EXISTS tx_notes (\
    \id TEXT PRIMARY KEY, user_id TEXT NOT NULL, tx_id TEXT NOT NULL, content TEXT NOT NULL)"
  _ <- execute_ conn
    "CREATE TABLE IF NOT EXISTS internal_balances (\
    \wallet_id TEXT NOT NULL, user_id TEXT NOT NULL, balance_sats BIGINT NOT NULL DEFAULT 0, \
    \PRIMARY KEY (wallet_id, user_id))"
  _ <- execute_ conn
    "CREATE TABLE IF NOT EXISTS transfers (\
    \id TEXT PRIMARY KEY, from_user TEXT NOT NULL, to_user TEXT NOT NULL, \
    \amount_sats BIGINT NOT NULL, created_at TEXT NOT NULL)"

  lock <- newMVar conn
  let withConn = withMVar lock

  pure AppStore
    { storeRegisterUser = \user -> withConn $ \c -> do
        _ <- execute c
          "INSERT INTO users (id, email, username, password_hash, totp_secret, totp_enabled) \
          \VALUES (?, ?, ?, ?, ?, ?)"
          ( uId user
          , uEmail user
          , uUsername user
          , uPasswordHash user
          , uTotpSecret user
          , uTotpEnabled user
          )
        pure ()

    , storeFindUserByEmail = \email -> withConn $ \c -> do
        rows <- query c
          "SELECT id, email, username, password_hash, totp_secret, totp_enabled \
          \FROM users WHERE LOWER(email) = LOWER(?)"
          (Only email)
        pure $ case map rowToUser rows of
          []    -> Nothing
          (u:_) -> Just u

    , storeFindUserById = \uid -> withConn $ \c -> do
        rows <- query c
          "SELECT id, email, username, password_hash, totp_secret, totp_enabled \
          \FROM users WHERE id = ?"
          (Only uid)
        pure $ case map rowToUser rows of
          []    -> Nothing
          (u:_) -> Just u

    , storeUpdateUser = \user -> withConn $ \c -> do
        _ <- execute c
          "UPDATE users SET email = ?, username = ?, password_hash = ?, \
          \totp_secret = ?, totp_enabled = ? WHERE id = ?"
          ( uEmail user
          , uUsername user
          , uPasswordHash user
          , uTotpSecret user
          , uTotpEnabled user
          , uId user
          )
        pure ()

    , storeSaveWallet = \sw -> withConn $ \c -> do
        let w       = swPublic sw
            tagsStr = T.intercalate "," (wTags w)
        _ <- execute c
          "INSERT INTO wallets (id, user_id, label, address, created_at, tags, watch_only, encrypted_key) \
          \VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
          ( wId w
          , wUserId w
          , wLabel w
          , wAddress w
          , wCreatedAt w
          , tagsStr
          , wWatchOnly w
          , swEncryptedKey sw
          )
        pure ()

    , storeListWallets = \uid -> withConn $ \c -> listWalletsPg c uid

    , storeFindWallet = \wid -> withConn $ \c -> do
        rows <- query c
          "SELECT id, user_id, label, address, created_at, tags, watch_only, encrypted_key \
          \FROM wallets WHERE id = ?"
          (Only wid)
        pure $ case map rowToWallet rows of
          []    -> Nothing
          (r:_) -> Just r

    , storeDeleteWallet = \uid wid -> withConn $ \c -> do
        n <- execute c "DELETE FROM wallets WHERE id = ? AND user_id = ?" (wid, uid)
        pure (n > 0)

    , storeUpdateWalletTags = \uid wid tags -> withConn $ \c -> do
        let tagsStr = T.intercalate "," tags
        n <- execute c "UPDATE wallets SET tags = ? WHERE id = ? AND user_id = ?" (tagsStr, wid, uid)
        pure (n > 0)

    , storeUpdateWalletEncryptedKey = \uid wid encKey -> withConn $ \c -> do
        n <- execute c "UPDATE wallets SET encrypted_key = ? WHERE id = ? AND user_id = ?" (encKey, wid, uid)
        pure (n > 0)

    , storeSaveContact = \contact -> withConn $ \c -> do
        _ <- execute c
          "INSERT INTO contacts (id, user_id, name, address) VALUES (?, ?, ?, ?)"
          (cId contact, cUserId contact, cName contact, cAddress contact)
        pure ()

    , storeListContacts = \uid -> withConn $ \c -> do
        rows <- query c
          "SELECT id, user_id, name, address FROM contacts WHERE user_id = ?"
          (Only uid)
        pure (map rowToContact rows)

    , storeDeleteContact = \uid cid -> withConn $ \c -> do
        n <- execute c "DELETE FROM contacts WHERE id = ? AND user_id = ?" (cid, uid)
        pure (n > 0)

    , storeSaveNote = \note -> withConn $ \c -> do
        _ <- execute c
          "INSERT INTO tx_notes (id, user_id, tx_id, content) VALUES (?, ?, ?, ?)"
          (tnId note, tnUserId note, tnTxId note, tnContent note)
        pure ()

    , storeListNotes = \uid txid -> withConn $ \c -> do
        rows <- query c
          "SELECT id, user_id, tx_id, content FROM tx_notes WHERE user_id = ? AND tx_id = ?"
          (uid, txid)
        pure (map rowToNote rows)

    , storeListAllNotes = \uid -> withConn $ \c -> do
        rows <- query c
          "SELECT id, user_id, tx_id, content FROM tx_notes WHERE user_id = ?"
          (Only uid)
        pure (map rowToNote rows)

    , storeDeleteNote = \uid nid -> withConn $ \c -> do
        n <- execute c "DELETE FROM tx_notes WHERE id = ? AND user_id = ?" (nid, uid)
        pure (n > 0)

    , storeGetInternalBalance = \uid wid -> withConn $ \c -> getBalancePg c uid wid

    , storeUpdateInternalBalance = \uid wid newBalance -> withConn $ \c ->
        updateBalancePg c uid wid newBalance

    , storeSaveTransfer = \tid fromUid toUid amount -> withConn $ \c -> do
        now <- getCurrentTime
        let nowText = T.pack $ formatTime defaultTimeLocale "%Y-%m-%dT%H:%M:%SZ" now
        saveTransferPg c tid fromUid toUid amount nowText

    , storeExecuteTransfer = \tid fromUid toUid amount -> withConn $ \c ->
        withTransaction c $ do
          fromWallets <- filter (not . wWatchOnly . swPublic) <$> listWalletsPg c fromUid
          toWallets   <- filter (not . wWatchOnly . swPublic) <$> listWalletsPg c toUid
          case toWallets of
            [] -> pure $ Left "Destinatario nao possui carteiras para receber"
            (toW : _) -> do
              mSource <- findWalletWithBalancePg c fromUid fromWallets amount
              case mSource of
                Nothing -> pure $ Left "Saldo off-chain insuficiente em todas as carteiras"
                Just (fromWid, currentBal) -> do
                  let toWid = wId (swPublic toW)
                  toBal <- getBalancePg c toUid toWid
                  now <- getCurrentTime
                  let nowText = T.pack $ formatTime defaultTimeLocale "%Y-%m-%dT%H:%M:%SZ" now
                  updateBalancePg c fromUid fromWid (currentBal - amount)
                  updateBalancePg c toUid toWid (toBal + amount)
                  saveTransferPg c tid fromUid toUid amount nowText
                  pure $ Right nowText

    , storeListTransfers = \uid -> withConn $ \c -> do
        rows <- query c
          "SELECT id, from_user, to_user, amount_sats, created_at FROM transfers \
          \WHERE from_user = ? OR to_user = ? ORDER BY created_at DESC"
          (uid, uid)
        pure (rows :: [(Text, Text, Text, Integer, Text)])
    }

listWalletsPg :: Connection -> Text -> IO [StoredWallet]
listWalletsPg c uid = do
  rows <- query c
    "SELECT id, user_id, label, address, created_at, tags, watch_only, encrypted_key \
    \FROM wallets WHERE user_id = ?"
    (Only uid)
  pure (map rowToWallet rows)

getBalancePg :: Connection -> Text -> Text -> IO Integer
getBalancePg c uid wid = do
  rows <- query c
    "SELECT balance_sats FROM internal_balances WHERE user_id = ? AND wallet_id = ?"
    (uid, wid)
  pure $ case (rows :: [Only Integer]) of
    []           -> 0
    (Only b : _) -> b

updateBalancePg :: Connection -> Text -> Text -> Integer -> IO ()
updateBalancePg c uid wid newBalance = do
  _ <- execute c
    "INSERT INTO internal_balances (wallet_id, user_id, balance_sats) VALUES (?, ?, ?) \
    \ON CONFLICT (wallet_id, user_id) DO UPDATE SET balance_sats = EXCLUDED.balance_sats"
    (wid, uid, newBalance)
  pure ()

saveTransferPg :: Connection -> Text -> Text -> Text -> Integer -> Text -> IO ()
saveTransferPg c tid fromUid toUid amount nowText = do
  _ <- execute c
    "INSERT INTO transfers (id, from_user, to_user, amount_sats, created_at) \
    \VALUES (?, ?, ?, ?, ?)"
    (tid, fromUid, toUid, amount, nowText)
  pure ()

findWalletWithBalancePg :: Connection -> Text -> [StoredWallet] -> Integer -> IO (Maybe (Text, Integer))
findWalletWithBalancePg _ _ [] _ = pure Nothing
findWalletWithBalancePg c uid (sw:rest) needed = do
  let wid = wId (swPublic sw)
  bal <- getBalancePg c uid wid
  if bal >= needed
    then pure $ Just (wid, bal)
    else findWalletWithBalancePg c uid rest needed
