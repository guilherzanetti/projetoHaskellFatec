module Handlers
  ( AppAPI
  , Config(..)
  , walletServer
  ) where

import Servant
import Data.Aeson (encode, object, (.=), Value, FromJSON(..), withObject, (.:))
import Data.Text (Text)
import qualified Data.Text as T
import Data.Time.Clock (getCurrentTime)
import Data.Time.Format (formatTime, defaultTimeLocale)
import Data.UUID.V4 (nextRandom)
import qualified Data.UUID as UUID
import Control.Monad (when, unless, forM_)
import Control.Monad.IO.Class (liftIO)
import System.Environment (lookupEnv)

import Crypto
import SecurityMiddleware (buildSessionCookie, clearSessionCookie)
import WalletTypes
import WalletStore (AppStore(..))
import WalletService
import UserTypes

type AuthHeader = Header "Authorization" Text

type AppAPI =
       "api" :> "auth" :> AuthAPI
  :<|> "api" :> ProtectedAPI

type SetCookieHeader = Header "Set-Cookie" Text

type AuthAPI =
       "register" :> ReqBody '[JSON] RegisterRequest :> Post '[JSON] (Headers '[SetCookieHeader] AuthResponse)
  :<|> "login"    :> ReqBody '[JSON] LoginRequest    :> Post '[JSON] (Headers '[SetCookieHeader] AuthResponse)
  :<|> "logout"   :> Post '[JSON] (Headers '[SetCookieHeader] Value)
  :<|> "me"       :> AuthHeader :> Get '[JSON] User

type ProtectedAPI =
       "wallets" :> AuthHeader :> WalletRoutes
  :<|> "transfers" :> AuthHeader :> TransferRoutes
  :<|> "users"   :> Capture "userId" Text :> AuthHeader :> UserRoutes

type WalletRoutes =
       ReqBody '[JSON] CreateWalletRequest :> Post '[JSON] CreateWalletResponse
  :<|> "import" :> ReqBody '[JSON] ImportWalletRequest :> Post '[JSON] CreateWalletResponse
  :<|> "import-watch" :> ReqBody '[JSON] ImportWatchOnlyRequest :> Post '[JSON] Wallet
  :<|> "fee-estimate" :> Get '[JSON] FeeEstimate
  :<|> Get '[JSON] [Wallet]
  :<|> "consolidated" :> Get '[JSON] ConsolidatedBalance
  :<|> "price" :> Get '[JSON] PriceResponse
  :<|> "price-history" :> QueryParam "currency" Text :> QueryParam "days" Int :> Get '[JSON] PriceHistoryResponse
  :<|> Capture "id" Text :> "balance" :> Get '[JSON] CombinedBalance
  :<|> Capture "id" Text :> "transactions" :> Get '[JSON] Value
  :<|> Capture "id" Text :> "send" :> ReqBody '[JSON] SendRequest :> Post '[JSON] SendResponse
  :<|> Capture "id" Text :> "tags" :> ReqBody '[JSON] TagUpdateRequest :> Put '[JSON] Wallet
  :<|> Capture "id" Text :> Delete '[JSON] NoContent

type TransferRoutes =
       ReqBody '[JSON] TransferRequest :> Post '[JSON] TransferResponse
  :<|> Get '[JSON] [TransferResponse]

type UserRoutes =
       "contacts" :> (
            Get '[JSON] [Contact]
       :<|> ReqBody '[JSON] ContactRequest :> Post '[JSON] Contact
       :<|> Capture "contactId" Text :> DeleteNoContent
       )
  :<|> "notes" :> (
            QueryParam "txId" Text :> Get '[JSON] [TxNote]
       :<|> ReqBody '[JSON] NoteRequest :> Post '[JSON] TxNote
       :<|> Capture "noteId" Text :> DeleteNoContent
       )
  :<|> "totp" :> "setup" :> Post '[JSON] TotpSetupResponse
  :<|> "totp" :> "enable" :> ReqBody '[JSON] EnableTotpRequest :> Post '[JSON] User
  :<|> "password" :> ReqBody '[JSON] ChangePasswordRequest :> Post '[JSON] User
  :<|> "username" :> ReqBody '[JSON] ChangeUsernameRequest :> Post '[JSON] User

data Config = Config
  { cfgGenerateScript :: !FilePath
  , cfgImportScript   :: !FilePath
  , cfgSendScript     :: !FilePath
  , cfgPythonBin      :: !FilePath
  , cfgNetwork        :: !Text
  }

newtype TagUpdateRequest = TagUpdateRequest { turTags :: [Text] }

instance FromJSON TagUpdateRequest where
  parseJSON = withObject "TagUpdateRequest" $ \v ->
    TagUpdateRequest <$> v .: "tags"

walletServer :: AppStore -> Config -> Server AppAPI
walletServer store cfg = authServer store :<|> protectedServer store cfg

authServer :: AppStore -> Server AuthAPI
authServer store =
       registerHandler store
  :<|> loginHandler store
  :<|> logoutHandler
  :<|> meHandler store

isCookieSecure :: IO Bool
isCookieSecure = do
  mRender <- lookupEnv "RENDER"
  mSec    <- lookupEnv "COOKIE_SECURE"
  pure $ case (mRender, mSec) of
    (Just v, _) | not (null v) -> True
    (_, Just "true")           -> True
    (_, Just "1")              -> True
    _                          -> False

protectedServer :: AppStore -> Config -> Server ProtectedAPI
protectedServer store cfg = walletRoutes store cfg :<|> transferRoutes store :<|> userRoutes store

walletRoutes :: AppStore -> Config -> Maybe Text -> Server WalletRoutes
walletRoutes store cfg mAuth =
       createHandler       store cfg mAuth
  :<|> importHandler       store cfg mAuth
  :<|> importWatchHandler  store cfg mAuth
  :<|> feeEstHandler       cfg
  :<|> listHandler         store mAuth
  :<|> consolidatedHandler store cfg mAuth
  :<|> priceHandler
  :<|> priceHistoryHandler
  :<|> balanceHandler      store cfg mAuth
  :<|> txHandler           store cfg mAuth
  :<|> sendHandler         store cfg mAuth
  :<|> updateTagsHandler   store mAuth
  :<|> deleteHandler       store mAuth

transferRoutes :: AppStore -> Maybe Text -> Server TransferRoutes
transferRoutes store mAuth =
       transferHandler store mAuth
  :<|> listTransfersHandler store mAuth

userRoutes :: AppStore -> Text -> Maybe Text -> Server UserRoutes
userRoutes store uid mAuth =
       contactsHandler store uid mAuth
  :<|> notesHandler store uid mAuth
  :<|> totpSetupHandler store uid mAuth
  :<|> totpEnableHandler store uid mAuth
  :<|> changePasswordHandler store uid mAuth
  :<|> changeUsernameHandler store uid mAuth

registerHandler :: AppStore -> RegisterRequest -> Handler (Headers '[SetCookieHeader] AuthResponse)
registerHandler store req = do
  let email = T.toLower (T.strip (rrEmail req))
      mUsername = T.strip <$> rrUsername req
  when (T.null email || not (T.isInfixOf "@" email) || not (T.isInfixOf "." email)) $
    throwError $ errFor 400 "Email invalido"
  when (T.length (rrPassword req) < 6) $
    throwError $ errFor 400 "Senha deve ter pelo menos 6 caracteres"
  case mUsername of
    Just un | not (T.null un) && (T.length un < 3 || T.length un > 30) ->
      throwError $ errFor 400 "Username deve ter entre 3 e 30 caracteres"
    _ -> pure ()
  existing <- liftIO $ storeFindUserByEmail store email
  case existing of
    Just _  -> throwError $ errFor 409 "Email ja cadastrado"
    Nothing -> do
      uid <- liftIO $ T.pack . UUID.toString <$> nextRandom
      ph  <- liftIO $ hashPassword (rrPassword req)
      let cleanUsername = case mUsername of
            Just un | not (T.null un) -> Just un
            _                         -> Nothing
          user = User uid email cleanUsername ph Nothing False
      liftIO $ storeRegisterUser store user
      token <- liftIO $ createJWT uid
      sec <- liftIO isCookieSecure
      pure $ addHeader (buildSessionCookie sec token) (AuthResponse token user)

loginHandler :: AppStore -> LoginRequest -> Handler (Headers '[SetCookieHeader] AuthResponse)
loginHandler store req = do
  let email = T.toLower (T.strip (lrEmail req))
  mUser <- liftIO $ storeFindUserByEmail store email
  case mUser of
    Nothing -> throwError $ errFor 401 "Credenciais invalidas"
    Just user
      | not (verifyPassword (lrPassword req) (uPasswordHash user)) ->
          throwError $ errFor 401 "Credenciais invalidas"
      | uTotpEnabled user ->
          case lrOtpCode req of
            Nothing  -> throwError $ errFor 403 "Codigo OTP necessario"
            Just code -> do
              valid <- liftIO $ verifyTOTP (maybe "" id (uTotpSecret user)) code
              if valid then issueToken user
              else throwError $ errFor 401 "Codigo OTP invalido"
      | otherwise -> issueToken user
  where
    issueToken user = do
      token <- liftIO $ createJWT (uId user)
      sec <- liftIO isCookieSecure
      pure $ addHeader (buildSessionCookie sec token) (AuthResponse token user)

logoutHandler :: Handler (Headers '[SetCookieHeader] Value)
logoutHandler = do
  sec <- liftIO isCookieSecure
  pure $ addHeader (clearSessionCookie sec) (object ["ok" .= True])

meHandler :: AppStore -> Maybe Text -> Handler User
meHandler store mAuth = do
  uid <- requireAuth mAuth
  liftIO (storeFindUserById store uid) >>= maybe (throwError $ sessionError "Usuario nao encontrado") pure

createHandler :: AppStore -> Config -> Maybe Text -> CreateWalletRequest -> Handler CreateWalletResponse
createHandler store cfg mAuth req = do
  uid <- requireAuth mAuth
  let label = T.strip (cwrLabel req)
  when (T.null label) $
    throwError $ errFor 400 "Nome da carteira obrigatorio"
  when (T.length (cwrPassword req) < 6) $
    throwError $ errFor 400 "Senha deve ter pelo menos 6 caracteres"
  mUser <- liftIO $ storeFindUserById store uid
  user  <- maybe (throwError err404) pure mUser
  unless (verifyPassword (cwrPassword req) (uPasswordHash user)) $
    throwError $ errFor 401 "Senha da conta incorreta"
  gw <- liftIO (generateWallet (cfgPythonBin cfg) (cfgNetwork cfg) (cfgGenerateScript cfg)) >>= orServerError 500
  encKey <- liftIO $ encryptPrivateKey (cwrPassword req) (gwPrivateKey gw)
  makeAndSave store uid label (cwrTags req) False gw (Just encKey)

importHandler :: AppStore -> Config -> Maybe Text -> ImportWalletRequest -> Handler CreateWalletResponse
importHandler store cfg mAuth req = do
  uid <- requireAuth mAuth
  let label = T.strip (iwrLabel req)
  when (T.null label) $
    throwError $ errFor 400 "Nome da carteira obrigatorio"
  when (T.length (iwrPassword req) < 6) $
    throwError $ errFor 400 "Senha de criptografia deve ter pelo menos 6 caracteres"
  gw <- liftIO (importWallet (cfgPythonBin cfg) (cfgNetwork cfg) (cfgImportScript cfg) (iwrMnemonic req)) >>= orServerError 400
  encKey <- liftIO $ encryptPrivateKey (iwrPassword req) (gwPrivateKey gw)
  makeAndSave store uid label (iwrTags req) False gw (Just encKey)

importWatchHandler :: AppStore -> Config -> Maybe Text -> ImportWatchOnlyRequest -> Handler Wallet
importWatchHandler store cfg mAuth req = do
  uid <- requireAuth mAuth
  let label = T.strip (worLabel req)
      addr  = T.strip (worAddress req)
  when (T.null label) $
    throwError $ errFor 400 "Nome da carteira obrigatorio"
  unless (isValidBitcoinAddress (cfgNetwork cfg) addr) $
    throwError $ errFor 400 "Endereco Bitcoin invalido para a rede configurada"
  wid <- liftIO $ T.pack . UUID.toString <$> nextRandom
  now <- liftIO $ T.pack . formatTime defaultTimeLocale "%Y-%m-%dT%H:%M:%SZ" <$> getCurrentTime
  let wallet = Wallet wid uid label addr now (worTags req) True
      stored = StoredWallet wallet Nothing
  liftIO $ storeSaveWallet store stored
  pure wallet

feeEstHandler :: Config -> Handler FeeEstimate
feeEstHandler cfg = liftIO (fetchFeeEstimate (cfgNetwork cfg)) >>= orServerError 502

listHandler :: AppStore -> Maybe Text -> Handler [Wallet]
listHandler store mAuth = do
  uid <- requireAuth mAuth
  liftIO $ map swPublic <$> storeListWallets store uid

consolidatedHandler :: AppStore -> Config -> Maybe Text -> Handler ConsolidatedBalance
consolidatedHandler store cfg mAuth = do
  uid <- requireAuth mAuth
  wallets <- liftIO $ storeListWallets store uid
  let addrs = map (wAddress . swPublic) wallets
  result <- liftIO $ fetchConsolidatedBalance (fetchBalance (cfgNetwork cfg)) addrs
  case result of
    Right cb -> pure cb
    Left err -> throwError $ errFor 502 err

priceHandler :: Handler PriceResponse
priceHandler = do
  result <- liftIO fetchPrices
  case result of
    Right p  -> pure p
    Left err -> throwError $ errFor 502 err

priceHistoryHandler :: Maybe Text -> Maybe Int -> Handler PriceHistoryResponse
priceHistoryHandler mCurr mDays = do
  let curr = maybe "brl" id mCurr
      days = maybe 1 id mDays
  result <- liftIO $ fetchPriceHistory curr days
  case result of
    Right h  -> pure h
    Left err -> throwError $ errFor 502 err

balanceHandler :: AppStore -> Config -> Maybe Text -> Text -> Handler CombinedBalance
balanceHandler store cfg mAuth wid = do
  uid <- requireAuth mAuth
  sw  <- requireWallet store uid wid
  let addr = wAddress (swPublic sw)
  balResult <- liftIO $ fetchBalance (cfgNetwork cfg) addr
  offChain  <- liftIO $ storeGetInternalBalance store uid wid
  case balResult of
    Left err ->
      pure $ CombinedBalance
        { cbOnChainAvailable = False
        , cbOnChainError     = Just (T.pack err)
        , cbOnChainSats      = 0
        , cbOffChainSats     = offChain
        , cbTotalSats        = 0
        , cbOnChainBtc       = 0
        , cbOffChainBtc      = satsToBtc offChain
        , cbCombinedBtc      = 0
        }
    Right br -> do
      let onChain = brConfirmedSats br
      pure $ CombinedBalance
        { cbOnChainAvailable = True
        , cbOnChainError     = Nothing
        , cbOnChainSats      = onChain
        , cbOffChainSats     = offChain
        , cbTotalSats        = onChain
        , cbOnChainBtc       = satsToBtc onChain
        , cbOffChainBtc      = satsToBtc offChain
        , cbCombinedBtc      = satsToBtc onChain
        }

txHandler :: AppStore -> Config -> Maybe Text -> Text -> Handler Value
txHandler store cfg mAuth wid = do
  uid <- requireAuth mAuth
  sw  <- requireWallet store uid wid
  liftIO (fetchTransactions (cfgNetwork cfg) (wAddress (swPublic sw))) >>= orServerError 502

sendHandler :: AppStore -> Config -> Maybe Text -> Text -> SendRequest -> Handler SendResponse
sendHandler store cfg mAuth wid req = do
  uid <- requireAuth mAuth
  sw  <- requireWallet store uid wid
  when (wWatchOnly (swPublic sw)) $
    throwError $ errFor 400 "Carteira watch-only nao pode enviar"
  when (srAmountBtc req <= 0) $
    throwError $ errFor 400 "Valor de envio deve ser positivo"
  when (srFeeRateSatVbyte req <= 0) $
    throwError $ errFor 400 "Taxa deve ser positiva"
  let recipient = T.strip (srRecipient req)
  unless (isValidBitcoinAddress (cfgNetwork cfg) recipient) $
    throwError $ errFor 400 "Endereco de destino invalido para a rede configurada"
  mUser <- liftIO $ storeFindUserById store uid
  case mUser of
    Nothing -> throwError err404
    Just user -> do
      when (uTotpEnabled user) $
        case srOtpCode req of
          Nothing  -> throwError $ errFor 403 "Codigo OTP necessario"
          Just code -> do
            valid <- liftIO $ verifyTOTP (maybe "" id (uTotpSecret user)) code
            unless valid $ throwError $ errFor 401 "Codigo OTP invalido"
      case swEncryptedKey sw of
        Nothing -> throwError $ errFor 400 "Chave privada nao disponivel"
        Just encKey -> do
          mPk <- liftIO $ decryptWalletKeyWithLegacyFallback store user wid encKey (srPassword req)
          case mPk of
            Nothing -> throwError $ errFor 401 "Senha incorreta para descriptografar"
            Just pk -> do
              let addr = wAddress (swPublic sw)
              txHash <- liftIO (sendBitcoin (cfgPythonBin cfg) (cfgNetwork cfg) (cfgSendScript cfg) pk addr recipient (srAmountBtc req) (srFeeRateSatVbyte req))
                          >>= orServerError 400
              pure $ SendResponse txHash

-- | Decrypts a wallet key using the supplied password.
-- For legacy wallets created before v2 (encrypted with userId), verifies the
-- user's account password first, recovers the key, and transparently upgrades
-- the stored ciphertext to v2 encrypted with the user's password.
decryptWalletKeyWithLegacyFallback :: AppStore -> User -> Text -> Text -> Text -> IO (Maybe Text)
decryptWalletKeyWithLegacyFallback store user wid encKey password = do
  direct <- decryptPrivateKey password encKey
  case direct of
    Just pk -> do
      when (isLegacyEncryptedKey encKey) $ do
        upgraded <- encryptPrivateKey password pk
        _ <- storeUpdateWalletEncryptedKey store (uId user) wid upgraded
        pure ()
      pure (Just pk)
    Nothing
      | isLegacyEncryptedKey encKey && verifyPassword password (uPasswordHash user) -> do
          legacyPk <- decryptPrivateKey (uId user) encKey
          case legacyPk of
            Nothing -> pure Nothing
            Just pk -> do
              upgraded <- encryptPrivateKey password pk
              _ <- storeUpdateWalletEncryptedKey store (uId user) wid upgraded
              pure (Just pk)
      | otherwise -> pure Nothing

updateTagsHandler :: AppStore -> Maybe Text -> Text -> TagUpdateRequest -> Handler Wallet
updateTagsHandler store mAuth wid req = do
  uid <- requireAuth mAuth
  _   <- requireWallet store uid wid
  ok  <- liftIO $ storeUpdateWalletTags store uid wid (turTags req)
  if ok
    then do
      mSw <- liftIO $ storeFindWallet store wid
      case mSw of
        Just sw -> pure $ swPublic sw
        Nothing -> throwError err404
    else throwError err404

deleteHandler :: AppStore -> Maybe Text -> Text -> Handler NoContent
deleteHandler store mAuth wid = do
  uid <- requireAuth mAuth
  _   <- requireWallet store uid wid
  removed <- liftIO $ storeDeleteWallet store uid wid
  if removed then pure NoContent else throwError err404

contactsHandler :: AppStore -> Text -> Maybe Text -> Server
  (    Get '[JSON] [Contact]
  :<|> ReqBody '[JSON] ContactRequest :> Post '[JSON] Contact
  :<|> Capture "contactId" Text :> DeleteNoContent
  )
contactsHandler store uid mAuth =
       listContactsH
  :<|> createContactH
  :<|> deleteContactH
  where
    listContactsH = do
      _ <- requireAuthFor uid mAuth
      liftIO $ storeListContacts store uid
    createContactH req = do
      _ <- requireAuthFor uid mAuth
      let name = T.strip (crName req)
          addr = T.strip (crAddress req)
      when (T.null name || T.null addr) $
        throwError $ errFor 400 "Nome e endereco sao obrigatorios"
      cid <- liftIO $ T.pack . UUID.toString <$> nextRandom
      let contact = Contact cid uid name addr
      liftIO $ storeSaveContact store contact
      pure contact
    deleteContactH cid = do
      _ <- requireAuthFor uid mAuth
      removed <- liftIO $ storeDeleteContact store uid cid
      if removed then pure NoContent else throwError err404

notesHandler :: AppStore -> Text -> Maybe Text -> Server
  (    QueryParam "txId" Text :> Get '[JSON] [TxNote]
  :<|> ReqBody '[JSON] NoteRequest :> Post '[JSON] TxNote
  :<|> Capture "noteId" Text :> DeleteNoContent
  )
notesHandler store uid mAuth =
       listNotesH
  :<|> createNoteH
  :<|> deleteNoteH
  where
    listNotesH mTxId = do
      _ <- requireAuthFor uid mAuth
      case mTxId of
        Just txid | not (T.null (T.strip txid)) -> liftIO $ storeListNotes store uid (T.strip txid)
        _                                       -> liftIO $ storeListAllNotes store uid
    createNoteH req = do
      _ <- requireAuthFor uid mAuth
      let txid    = T.strip (nrTxId req)
          content = T.strip (nrContent req)
      when (T.null txid || T.null content) $
        throwError $ errFor 400 "txId e conteudo sao obrigatorios"
      nid <- liftIO $ T.pack . UUID.toString <$> nextRandom
      let note = TxNote nid uid txid content
      liftIO $ storeSaveNote store note
      pure note
    deleteNoteH nid = do
      _ <- requireAuthFor uid mAuth
      removed <- liftIO $ storeDeleteNote store uid nid
      if removed then pure NoContent else throwError err404

totpSetupHandler :: AppStore -> Text -> Maybe Text -> Handler TotpSetupResponse
totpSetupHandler store uid mAuth = do
  _ <- requireAuthFor uid mAuth
  secret <- liftIO generateTOTPSecret
  mUser <- liftIO $ storeFindUserById store uid
  case mUser of
    Nothing -> throwError err404
    Just user -> do
      when (uTotpEnabled user) $
        throwError $ errFor 409 "2FA ja esta ativo; reconfiguracao exige recuperacao autenticada"
      liftIO $ storeUpdateUser store user { uTotpSecret = Just secret }
      pure $ TotpSetupResponse secret (totpUri secret (uEmail user))

totpEnableHandler :: AppStore -> Text -> Maybe Text -> EnableTotpRequest -> Handler User
totpEnableHandler store uid mAuth req = do
  _ <- requireAuthFor uid mAuth
  mUser <- liftIO $ storeFindUserById store uid
  case mUser of
    Nothing -> throwError err404
    Just user -> do
      case uTotpSecret user of
        Nothing -> throwError $ errFor 400 "Configure o TOTP primeiro"
        Just secret -> do
          valid <- liftIO $ verifyTOTP secret (etrCode req)
          if valid
            then do
              let updated = user { uTotpEnabled = True }
              liftIO $ storeUpdateUser store updated
              pure updated
            else throwError $ errFor 401 "Codigo OTP invalido"

changePasswordHandler :: AppStore -> Text -> Maybe Text -> ChangePasswordRequest -> Handler User
changePasswordHandler store uid mAuth req = do
  _ <- requireAuthFor uid mAuth
  mUser <- liftIO $ storeFindUserById store uid
  case mUser of
    Nothing -> throwError err404
    Just user -> do
      unless (verifyPassword (cprCurrentPassword req) (uPasswordHash user)) $
        throwError $ errFor 401 "Senha atual incorreta"
      when (T.length (cprNewPassword req) < 6) $
        throwError $ errFor 400 "Nova senha deve ter pelo menos 6 caracteres"
      -- Re-encrypt any wallets encrypted with current password or legacy uid
      wallets <- liftIO $ storeListWallets store uid
      liftIO $ forM_ wallets $ \sw ->
        case swEncryptedKey sw of
          Nothing -> pure ()
          Just encKey -> do
            mPk <- decryptPrivateKey (cprCurrentPassword req) encKey
            mPk' <- case mPk of
              Just pk -> pure (Just pk)
              Nothing | isLegacyEncryptedKey encKey -> decryptPrivateKey uid encKey
              Nothing -> pure Nothing
            case mPk' of
              Nothing -> pure ()
              Just pk -> do
                reEncrypted <- encryptPrivateKey (cprNewPassword req) pk
                _ <- storeUpdateWalletEncryptedKey store uid (wId (swPublic sw)) reEncrypted
                pure ()
      newHash <- liftIO $ hashPassword (cprNewPassword req)
      let updated = user { uPasswordHash = newHash }
      liftIO $ storeUpdateUser store updated
      pure updated

changeUsernameHandler :: AppStore -> Text -> Maybe Text -> ChangeUsernameRequest -> Handler User
changeUsernameHandler store uid mAuth req = do
  _ <- requireAuthFor uid mAuth
  mUser <- liftIO $ storeFindUserById store uid
  case mUser of
    Nothing -> throwError err404
    Just user -> do
      let un = T.strip (curUsername req)
      when (T.length un < 3) $
        throwError $ errFor 400 "Username deve ter pelo menos 3 caracteres"
      when (T.length un > 30) $
        throwError $ errFor 400 "Username deve ter no maximo 30 caracteres"
      let updated = user { uUsername = Just un }
      liftIO $ storeUpdateUser store updated
      pure updated

satsToBtc :: Integer -> Double
satsToBtc = (/ 1.0e8) . fromIntegral

transferHandler :: AppStore -> Maybe Text -> TransferRequest -> Handler TransferResponse
transferHandler store mAuth req = do
  fromUid <- requireAuth mAuth
  when (trAmountSats req <= 0) $ throwError $ errFor 400 "Valor deve ser positivo"
  fromUser <- liftIO (storeFindUserById store fromUid) >>= maybe (throwError err404) pure
  unless (verifyPassword (trPassword req) (uPasswordHash fromUser)) $
    throwError $ errFor 401 "Senha incorreta"
  let recipientEmail = T.toLower (T.strip (trRecipientEmail req))
  mRecipient <- liftIO $ storeFindUserByEmail store recipientEmail
  case mRecipient of
    Nothing -> throwError $ errFor 404 "Destinatario nao encontrado"
    Just toUser -> do
      when (uId toUser == fromUid) $ throwError $ errFor 400 "Nao pode enviar para si mesmo"
      when (uTotpEnabled fromUser) $
        case trOtpCode req of
          Nothing  -> throwError $ errFor 403 "Codigo OTP necessario"
          Just code -> do
            valid <- liftIO $ verifyTOTP (maybe "" id (uTotpSecret fromUser)) code
            unless valid $ throwError $ errFor 401 "Codigo OTP invalido"
      tid <- liftIO $ T.pack . UUID.toString <$> nextRandom
      execResult <- liftIO $ storeExecuteTransfer store tid fromUid (uId toUser) (trAmountSats req)
      case execResult of
        Left errMsg -> throwError $ errFor 400 (T.unpack errMsg)
        Right createdAt ->
          pure $ TransferResponse
            { trsId         = tid
            , trsFromUser   = uEmail fromUser
            , trsToUser     = uEmail toUser
            , trsAmountSats = trAmountSats req
            , trsCreatedAt  = createdAt
            }

listTransfersHandler :: AppStore -> Maybe Text -> Handler [TransferResponse]
listTransfersHandler store mAuth = do
  uid <- requireAuth mAuth
  rows <- liftIO $ storeListTransfers store uid
  mapM (\(tid, fromUid, toUid, amt, cat) -> do
    fromUser <- liftIO $ storeFindUserById store fromUid
    toUser   <- liftIO $ storeFindUserById store toUid
    let fromEmail = maybe "unknown" uEmail fromUser
        toEmail   = maybe "unknown" uEmail toUser
    pure $ TransferResponse
      { trsId         = tid
      , trsFromUser   = fromEmail
      , trsToUser     = toEmail
      , trsAmountSats = amt
      , trsCreatedAt  = cat
      }) rows

requireAuth :: Maybe Text -> Handler Text
requireAuth Nothing = throwError $ sessionError "Token de autenticacao necessario"
requireAuth (Just header) = do
  token <- case T.words header of
    [scheme, value] | T.toCaseFold scheme == "bearer" -> pure value
    _ -> throwError $ sessionError "Cabecalho Authorization invalido"
  result <- liftIO $ validateJWT token
  case result of
    Nothing  -> throwError $ sessionError "Token invalido ou expirado"
    Just uid -> pure uid

sessionError :: Text -> ServerError
sessionError msg = err401
  { errBody = encode $ object ["error" .= msg, "code" .= ("invalid_session" :: Text)]
  , errHeaders = [("Content-Type", "application/json"), ("WWW-Authenticate", "Bearer")]
  }

requireAuthFor :: Text -> Maybe Text -> Handler Text
requireAuthFor targetUid mAuth = do
  uid <- requireAuth mAuth
  if uid == targetUid then pure uid
  else throwError $ errFor 403 "Acesso negado"

requireWallet :: AppStore -> Text -> Text -> Handler StoredWallet
requireWallet store uid wid = do
  mw <- liftIO $ storeFindWallet store wid
  case mw of
    Nothing -> throwError err404
    Just sw
      | wUserId (swPublic sw) /= uid -> throwError $ errFor 403 "Acesso negado"
      | otherwise -> pure sw

orServerError :: Int -> Either String a -> Handler a
orServerError _    (Right v)  = pure v
orServerError code (Left msg) = throwError (errFor code msg)

errFor :: Int -> String -> ServerError
errFor code msg = mkErr code (encode (object ["error" .= msg]))
  where
    mkErr 400 m = err400 { errBody = m }
    mkErr 401 m = err401 { errBody = m }
    mkErr 403 m = err403 { errBody = m }
    mkErr 404 m = err404 { errBody = m }
    mkErr 409 m = err409 { errBody = m }
    mkErr 502 m = err502 { errBody = m }
    mkErr _   m = err500 { errBody = m }

makeAndSave :: AppStore -> Text -> Text -> [Text] -> Bool -> GeneratedWallet -> Maybe Text -> Handler CreateWalletResponse
makeAndSave store uid label tags wo gw encKey = do
  wid <- liftIO $ T.pack . UUID.toString <$> nextRandom
  now <- liftIO $ T.pack . formatTime defaultTimeLocale "%Y-%m-%dT%H:%M:%SZ" <$> getCurrentTime
  let wallet = Wallet wid uid label (gwAddress gw) now tags wo
      stored = StoredWallet wallet encKey
  liftIO $ storeSaveWallet store stored
  pure $ CreateWalletResponse wallet (gwMnemonic gw)
