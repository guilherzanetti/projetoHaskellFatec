module HandlerSpec (spec) where

import Test.Hspec
import Servant (serve)
import Data.Proxy (Proxy(..))
import Data.Aeson (decode, encode, object, (.=))
import qualified Data.ByteString as BS
import qualified Data.ByteString.Lazy as LBS
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Network.HTTP.Types (statusCode)
import Network.Wai (defaultRequest, requestMethod, requestHeaders)
import Network.Wai.Test (SRequest(..), SResponse, runSession, setPath, simpleBody, simpleStatus, srequest)
import Crypto
import Handlers (AppAPI, Config(..), walletServer)
import qualified LocalStore
import WalletService (isValidBitcoinAddress)
import WalletStore
import WalletTypes
import UserTypes

spec :: Spec
spec = before fixture $ do
  describe "resource ownership" $ do
    it "does not delete another user's contact through the caller's URL" $ \store -> do
      token <- createJWT "alice"
      res <- perform store "DELETE" "/api/users/alice/contacts/bob-contact" (Just $ "Bearer " <> token) ""
      statusCode (simpleStatus res) `shouldBe` 404
      contacts <- storeListContacts store "bob"
      map cId contacts `shouldBe` ["bob-contact"]

    it "does not delete another user's note" $ \store -> do
      token <- createJWT "alice"
      res <- perform store "DELETE" "/api/users/alice/notes/bob-note" (Just $ "Bearer " <> token) ""
      statusCode (simpleStatus res) `shouldBe` 404
      notes <- storeListNotes store "bob" "tx1"
      map tnId notes `shouldBe` ["bob-note"]

    it "deletes the owner's contact and reports missing resources" $ \store -> do
      token <- createJWT "bob"
      let auth = Just $ "Bearer " <> token
      first <- perform store "DELETE" "/api/users/bob/contacts/bob-contact" auth ""
      statusCode (simpleStatus first) `shouldBe` 204
      second <- perform store "DELETE" "/api/users/bob/contacts/bob-contact" auth ""
      statusCode (simpleStatus second) `shouldBe` 404

    it "lists and deletes the owner's notes" $ \store -> do
      token <- createJWT "bob"
      let auth = Just $ "Bearer " <> token
      listRes <- perform store "GET" "/api/users/bob/notes" auth ""
      statusCode (simpleStatus listRes) `shouldBe` 200
      let decoded = decode (simpleBody listRes) :: Maybe [TxNote]
      fmap (map tnId) decoded `shouldBe` Just ["bob-note"]
      delRes <- perform store "DELETE" "/api/users/bob/notes/bob-note" auth ""
      statusCode (simpleStatus delRes) `shouldBe` 204
      notes <- storeListNotes store "bob" "tx1"
      notes `shouldSatisfy` null

  describe "session authentication" $ do
    it "requires a bearer scheme even when the token signature is valid" $ \store -> do
      token <- createJWT "alice"
      res <- perform store "GET" "/api/wallets" (Just $ "NotJWT " <> token) ""
      statusCode (simpleStatus res) `shouldBe` 401

    it "accepts the case-insensitive bearer scheme" $ \store -> do
      token <- createJWT "alice"
      res <- perform store "GET" "/api/wallets" (Just $ "bEaReR " <> token) ""
      statusCode (simpleStatus res) `shouldBe` 200

    it "rejects expired tokens at the HTTP boundary" $ \store -> do
      secret <- loadJWTSecret
      let token = createJWTAt secret 1700000000 "alice"
      res <- perform store "GET" "/api/wallets" (Just $ "Bearer " <> token) ""
      statusCode (simpleStatus res) `shouldBe` 401

  describe "transfer authorization and atomicity" $ do
    it "rejects an incorrect password without changing the balance" $ \store -> do
      token <- createJWT "alice"
      let payload = encode $ object
            [ "recipientEmail" .= ("bob@example.com" :: Text)
            , "amountSats"     .= (50 :: Integer)
            , "password"       .= ("incorrect" :: Text)
            ]
      res <- perform store "POST" "/api/transfers" (Just $ "Bearer " <> token) payload
      statusCode (simpleStatus res) `shouldBe` 401
      storeGetInternalBalance store "alice" "alice-wallet" `shouldReturn` 100

    it "does not debit when the recipient has no wallet" $ \store -> do
      token <- createJWT "alice"
      let payload = encode $ object
            [ "recipientEmail" .= ("bob@example.com" :: Text)
            , "amountSats"     .= (50 :: Integer)
            , "password"       .= ("correct-password" :: Text)
            ]
      res <- perform store "POST" "/api/transfers" (Just $ "Bearer " <> token) payload
      statusCode (simpleStatus res) `shouldBe` 400
      storeGetInternalBalance store "alice" "alice-wallet" `shouldReturn` 100

    it "atomically transfers credits when recipient has a non-watch wallet" $ \store -> do
      storeSaveWallet store $ StoredWallet (Wallet "bob-wallet" "bob" "Bob" "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" "2026-01-01" [] False) Nothing
      token <- createJWT "alice"
      let payload = encode $ object
            [ "recipientEmail" .= ("bob@example.com" :: Text)
            , "amountSats"     .= (40 :: Integer)
            , "password"       .= ("correct-password" :: Text)
            ]
      res <- perform store "POST" "/api/transfers" (Just $ "Bearer " <> token) payload
      statusCode (simpleStatus res) `shouldBe` 200
      storeGetInternalBalance store "alice" "alice-wallet" `shouldReturn` 60
      storeGetInternalBalance store "bob" "bob-wallet" `shouldReturn` 40

  describe "2FA setup" $ do
    it "does not replace the secret of an enabled account" $ \store -> do
      hash <- hashPassword "correct-password"
      storeUpdateUser store $ User "alice" "alice@example.com" Nothing hash (Just "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ") True
      token <- createJWT "alice"
      res <- perform store "POST" "/api/users/alice/totp/setup" (Just $ "Bearer " <> token) ""
      statusCode (simpleStatus res) `shouldBe` 409
      user <- storeFindUserById store "alice"
      fmap uTotpSecret user `shouldBe` Just (Just "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")

  describe "legacy wallet preservation on password change" $ do
    it "migrates a legacy uid-encrypted wallet to v2 with the new password" $ \store -> do
      legacyEnc <- encryptPrivateKeyLegacy "alice" "deadbeefcafebabe0102030405060708"
      storeSaveWallet store $ StoredWallet
        (Wallet "alice-legacy" "alice" "Legacy" "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" "2026-01-01" [] False)
        (Just legacyEnc)
      token <- createJWT "alice"
      let payload = encode $ object
            [ "currentPassword" .= ("correct-password" :: Text)
            , "newPassword"     .= ("new-secure-password" :: Text)
            ]
      res <- perform store "POST" "/api/users/alice/password" (Just $ "Bearer " <> token) payload
      statusCode (simpleStatus res) `shouldBe` 200
      Just upgraded <- storeFindWallet store "alice-legacy"
      case swEncryptedKey upgraded of
        Nothing -> expectationFailure "Expected encrypted key to remain present"
        Just newEnc -> do
          T.isPrefixOf "v2:" newEnc `shouldBe` True
          decryptPrivateKey "new-secure-password" newEnc `shouldReturn` Just "deadbeefcafebabe0102030405060708"

  describe "address validation" $ do
    it "validates mainnet and testnet addresses properly" $ \_ -> do
      isValidBitcoinAddress "mainnet" "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" `shouldBe` True
      isValidBitcoinAddress "mainnet" "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4" `shouldBe` True
      isValidBitcoinAddress "mainnet" "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx" `shouldBe` False
      isValidBitcoinAddress "testnet" "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx" `shouldBe` True
      isValidBitcoinAddress "testnet" "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" `shouldBe` False

    it "rejects invalid watch-only addresses" $ \store -> do
      token <- createJWT "alice"
      let payload = encode $ object
            [ "label"   .= ("Watch" :: Text)
            , "address" .= ("not-a-bitcoin-address" :: Text)
            ]
      res <- perform store "POST" "/api/wallets/import-watch" (Just $ "Bearer " <> token) payload
      statusCode (simpleStatus res) `shouldBe` 400

fixture :: IO AppStore
fixture = do
  store <- LocalStore.newLocalStore ":memory:"
  hash <- hashPassword "correct-password"
  storeRegisterUser store $ User "alice" "alice@example.com" Nothing hash Nothing False
  storeRegisterUser store $ User "bob" "bob@example.com" Nothing hash Nothing False
  storeSaveContact store $ Contact "bob-contact" "bob" "Friend" "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"
  storeSaveNote store $ TxNote "bob-note" "bob" "tx1" "Private note"
  storeSaveWallet store $ StoredWallet (Wallet "alice-wallet" "alice" "Test" "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa" "2026-01-01" [] False) Nothing
  storeUpdateInternalBalance store "alice" "alice-wallet" 100
  pure store

perform :: AppStore -> BS.ByteString -> BS.ByteString -> Maybe Text -> LBS.ByteString -> IO SResponse
perform store method path auth body =
  runSession (srequest $ SRequest req body) app
  where
    req = (setPath defaultRequest path)
      { requestMethod = method
      , requestHeaders = [("Content-Type", "application/json")]
          ++ maybe [] (\header -> [("Authorization", TE.encodeUtf8 header)]) auth
      }
    app = serve (Proxy :: Proxy AppAPI) $ walletServer store (Config "unused" "unused" "unused" "python3" "mainnet")
