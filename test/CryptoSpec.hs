module CryptoSpec (spec) where

import Test.Hspec
import Crypto
import qualified Data.ByteString as BS
import qualified Data.ByteString.Base64.URL as B64URL
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE

spec :: Spec
spec = do
  describe "hashPassword / verifyPassword" $ do
    it "hashes a password and verifies it correctly" $ do
      hash <- hashPassword "minhasenha123"
      verifyPassword "minhasenha123" hash `shouldBe` True

    it "rejects wrong password" $ do
      hash <- hashPassword "minhasenha123"
      verifyPassword "senhaerrada" hash `shouldBe` False

    it "rejects malformed hashes instead of using a zero hash" $ do
      verifyPassword "password" ":AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" `shouldBe` False
      verifyPassword "password" "invalid:invalid" `shouldBe` False
      verifyPassword "password" "v2:invalid:invalid" `shouldBe` False

    it "produces different hashes for same password (unique salt)" $ do
      hash1 <- hashPassword "mesmasenha"
      hash2 <- hashPassword "mesmasenha"
      hash1 `shouldNotBe` hash2

    it "hash is versioned and not plaintext" $ do
      hash <- hashPassword "testepass"
      hash `shouldNotBe` "testepass"
      T.isPrefixOf "v2:" hash `shouldBe` True
      T.length hash `shouldSatisfy` (> 20)

  describe "encryptPrivateKey / decryptPrivateKey" $ do
    it "encrypts (v2) and decrypts correctly with right key" $ do
      encrypted <- encryptPrivateKey "minhachave" "chaveprivada123"
      T.isPrefixOf "v2:" encrypted `shouldBe` True
      isLegacyEncryptedKey encrypted `shouldBe` False
      result <- decryptPrivateKey "minhachave" encrypted
      result `shouldBe` Just "chaveprivada123"

    it "uses random salt so encrypting same secret twice differs" $ do
      enc1 <- encryptPrivateKey "minhachave" "chaveprivada123"
      enc2 <- encryptPrivateKey "minhachave" "chaveprivada123"
      enc1 `shouldNotBe` enc2

    it "decrypts legacy v1 payloads for backward compatibility" $ do
      legacyEnc <- encryptPrivateKeyLegacy "legacy-user-id" "deadbeef01020304"
      isLegacyEncryptedKey legacyEnc `shouldBe` True
      result <- decryptPrivateKey "legacy-user-id" legacyEnc
      result `shouldBe` Just "deadbeef01020304"

    it "fails to decrypt with wrong key" $ do
      encrypted <- encryptPrivateKey "minhachave" "chaveprivada123"
      result <- decryptPrivateKey "chaveerrada" encrypted
      result `shouldBe` Nothing

    it "encrypted text is different from plaintext" $ do
      encrypted <- encryptPrivateKey "chave" "dadossecretos"
      encrypted `shouldNotBe` "dadossecretos"

  describe "createJWT / validateJWT" $ do
    it "creates and validates a token" $ do
      token <- createJWT "user123"
      result <- validateJWT token
      result `shouldBe` Just "user123"

    it "rejects invalid token" $ do
      result <- validateJWT "tokeninvalido.aqui.agora"
      result `shouldBe` Nothing

    it "rejects tampered token" $ do
      token <- createJWT "user123"
      let tampered = T.cons (if T.head token == 'A' then 'B' else 'A') (T.tail token)
      result <- validateJWT tampered
      result `shouldBe` Nothing

    it "different users get different tokens" $ do
      token1 <- createJWT "user1"
      token2 <- createJWT "user2"
      token1 `shouldNotBe` token2

    it "expires after 24 hours, including across UTC midnight" $ do
      let now = 1700000000
          secret = "test-only-secret-for-expiration-checks-12345"
          token = createJWTAt secret now "user1"
      validateJWTAt secret (now + 86399) token `shouldBe` Just "user1"
      validateJWTAt secret (now + 86400) token `shouldBe` Nothing
      validateJWTAt secret (now + 172800) token `shouldBe` Nothing

    it "rejects future issuance and tokens signed with another secret" $ do
      let now = 1700000000
          secret = "test-only-secret-for-expiration-checks-12345"
          token = createJWTAt secret now "user1"
      validateJWTAt secret (now - 1) token `shouldBe` Nothing
      validateJWTAt "another-test-secret-for-rotation-12345" now token `shouldBe` Nothing

    it "rejects unsigned (alg:none) tokens and tokens without mandatory claims" $ do
      let secret = "test-only-secret-for-expiration-checks-12345"
          hdrNone = TE.decodeUtf8 $ B64URL.encodeUnpadded "{\"alg\":\"none\",\"typ\":\"JWT\"}"
          payload = TE.decodeUtf8 $ B64URL.encodeUnpadded "{\"sub\":\"user1\"}"
          unsignedToken = hdrNone <> "." <> payload <> "."
      validateJWTAt secret 1700000000 unsignedToken `shouldBe` Nothing

    it "serializes subjects as JSON instead of interpolating them" $ do
      let secret = "test-only-secret-for-escaping-checks-12345"
          subject = "user\",\"exp\":9999999999,\"x\":\""
      validateJWTAt secret 1700000000 (createJWTAt secret 1700000000 subject) `shouldBe` Just subject

  describe "Base32 and TOTP (RFC 6238)" $ do
    it "encodes and decodes Base32 round-trip" $ do
      let raw = TE.encodeUtf8 "12345678901234567890"
          b32 = encodeBase32 raw
      b32 `shouldBe` "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
      decodeBase32 b32 `shouldBe` Just raw

    it "matches official RFC 6238 SHA-1 test vectors (6 digits)" $ do
      let rfcSecret = encodeBase32 (TE.encodeUtf8 "12345678901234567890")
      generateTOTPCodeAt rfcSecret 59         `shouldBe` Just "287082"
      generateTOTPCodeAt rfcSecret 1111111109 `shouldBe` Just "081804"
      generateTOTPCodeAt rfcSecret 1111111111 `shouldBe` Just "050471"
      generateTOTPCodeAt rfcSecret 1234567890 `shouldBe` Just "005924"
      generateTOTPCodeAt rfcSecret 2000000000 `shouldBe` Just "279037"

    it "verifies valid TOTP within +/- 1 time step and rejects outside window" $ do
      let rfcSecret = encodeBase32 (TE.encodeUtf8 "12345678901234567890")
      verifyTOTPAt rfcSecret 1234567890 "005924" `shouldBe` True
      verifyTOTPAt rfcSecret (1234567890 + 30) "005924" `shouldBe` True
      verifyTOTPAt rfcSecret (1234567890 - 30) "005924" `shouldBe` True
      verifyTOTPAt rfcSecret (1234567890 + 90) "005924" `shouldBe` False
      verifyTOTPAt rfcSecret 1234567890 "abcdef" `shouldBe` False

    it "generates unique valid Base32 secrets and well-formed otpauth URI" $ do
      secret1 <- generateTOTPSecret
      secret2 <- generateTOTPSecret
      T.length secret1 `shouldBe` 32
      secret1 `shouldNotBe` secret2
      decodeBase32 secret1 `shouldSatisfy` (/= Nothing)
      let uri = totpUri secret1 "user+test@example.com"
      T.isInfixOf "user%2Btest%40example.com" uri `shouldBe` True
      T.isInfixOf "algorithm=SHA1" uri `shouldBe` True

  describe "generateRandomBytes" $ do
    it "generates requested number of bytes" $ do
      bytes <- generateRandomBytes 32
      BS.length bytes `shouldBe` 32

    it "generates different bytes each time" $ do
      bytes1 <- generateRandomBytes 16
      bytes2 <- generateRandomBytes 16
      bytes1 `shouldNotBe` bytes2
