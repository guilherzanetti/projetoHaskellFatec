module Crypto
  ( encryptPrivateKey
  , encryptPrivateKeyLegacy
  , decryptPrivateKey
  , isLegacyEncryptedKey
  , hashPassword
  , verifyPassword
  , createJWT
  , validateJWT
  , loadJWTSecret
  , createJWTAt
  , validateJWTAt
  , generateTOTPSecret
  , generateTOTPCodeAt
  , verifyTOTP
  , verifyTOTPAt
  , totpUri
  , encodeBase32
  , decodeBase32
  , generateRandomBase64
  , generateRandomBytes
  ) where

import qualified Crypto.Cipher.AES as AES
import qualified Crypto.Cipher.Types as CT
import qualified Crypto.Error as CE
import qualified Crypto.KDF.Argon2 as Argon2
import qualified Crypto.MAC.HMAC as HMAC
import Crypto.Hash (SHA1(..), SHA256(..))
import qualified Crypto.Random as Random
import Data.Aeson (FromJSON(..), eitherDecodeStrict', encode, object, withObject, (.:), (.=))
import qualified Data.ByteArray as BA
import qualified Data.ByteString as BS
import qualified Data.ByteString.Base64 as B64
import qualified Data.ByteString.Base64.URL as B64URL
import qualified Data.ByteString.Char8 as BS8
import qualified Data.ByteString.Lazy as LBS
import Data.Bits (shiftL, shiftR, (.&.), (.|.))
import Data.Char (isAlphaNum, isDigit, toUpper)
import Data.Int (Int64)
import qualified Data.Text as T
import qualified Data.Text.Encoding as TE
import Data.Time.Clock.POSIX (POSIXTime, getPOSIXTime)
import Data.Word (Word8, Word64)
import Numeric (showHex)
import System.Environment (lookupEnv)

appPepper :: BS.ByteString
appPepper = "HaskellWallet_v3_2024"

pkV2Prefix :: T.Text
pkV2Prefix = "v2:"

pkV2Aad :: BS.ByteString
pkV2Aad = "haskell-wallet:pk:v2"

pwV2Prefix :: T.Text
pwV2Prefix = "v2:"

jwtIssuer :: T.Text
jwtIssuer = "HaskellWallet"

jwtAudience :: T.Text
jwtAudience = "haskell-wallet"

jwtTtlSeconds :: Integer
jwtTtlSeconds = 86400

loadJWTSecret :: IO T.Text
loadJWTSecret = do
  configured <- lookupEnv "JWT_SECRET"
  case T.pack <$> configured of
    Just secret
      | BS.length (TE.encodeUtf8 secret) >= 32
      , T.strip secret == secret
      , secret /= "HaskellWallet_JWT_Secret_Change_In_Production_2024" -> pure secret
    _ -> ioError $ userError "JWT_SECRET deve conter um segredo novo com pelo menos 32 bytes, sem espacos nas extremidades"

isLegacyEncryptedKey :: T.Text -> Bool
isLegacyEncryptedKey = not . T.isPrefixOf pkV2Prefix

-- | Versioned v2 encryption: random 16-byte salt + Argon2id + random 12-byte IV + AES-256-GCM with AAD.
encryptPrivateKey :: T.Text -> T.Text -> IO T.Text
encryptPrivateKey keyText plainText = do
  salt <- generateRandomBytes 16
  ivBS <- generateRandomBytes 12
  keyBytes <- deriveKeyV2 (TE.encodeUtf8 keyText) salt
  let plainBytes = TE.encodeUtf8 plainText
  case CT.cipherInit keyBytes of
    CE.CryptoFailed _ -> ioError $ userError "Falha ao inicializar criptografia"
    CE.CryptoPassed (aes :: AES.AES256) ->
      case CT.aeadInit CT.AEAD_GCM aes ivBS of
        CE.CryptoFailed _ -> ioError $ userError "Falha ao inicializar criptografia"
        CE.CryptoPassed aead ->
          let (tag, encrypted) = CT.aeadSimpleEncrypt aead pkV2Aad plainBytes 16
              tagBS = BA.convert tag :: BS.ByteString
              combined = salt <> ivBS <> tagBS <> encrypted
          in  pure $ pkV2Prefix <> TE.decodeUtf8 (B64.encode combined)

-- | Legacy v1 format kept exclusively for migration/compatibility tests.
encryptPrivateKeyLegacy :: T.Text -> T.Text -> IO T.Text
encryptPrivateKeyLegacy keyText plainText = do
  ivBS <- generateRandomBytes 12
  let keyBytes   = deriveKeyLegacy (TE.encodeUtf8 keyText)
      plainBytes = TE.encodeUtf8 plainText
  case CT.cipherInit keyBytes of
    CE.CryptoFailed _ -> ioError $ userError "Falha ao inicializar criptografia"
    CE.CryptoPassed (aes :: AES.AES256) ->
      case CT.aeadInit CT.AEAD_GCM aes ivBS of
        CE.CryptoFailed _ -> ioError $ userError "Falha ao inicializar criptografia"
        CE.CryptoPassed aead ->
          let (tag, encrypted) = CT.aeadSimpleEncrypt aead BS.empty plainBytes 16
              tagBS = BA.convert tag :: BS.ByteString
              combined = ivBS <> tagBS <> encrypted
          in  pure $ TE.decodeUtf8 (B64.encode combined)

-- | Decrypts both v2 ("v2:...") and legacy v1 payloads while preserving existing wallets.
decryptPrivateKey :: T.Text -> T.Text -> IO (Maybe T.Text)
decryptPrivateKey keyText encText =
  case T.stripPrefix pkV2Prefix encText of
    Just payload -> decryptPrivateKeyV2 keyText payload
    Nothing      -> decryptPrivateKeyLegacy keyText encText

decryptPrivateKeyV2 :: T.Text -> T.Text -> IO (Maybe T.Text)
decryptPrivateKeyV2 keyText payload =
  case B64.decode (TE.encodeUtf8 payload) of
    Left _ -> pure Nothing
    Right combined
      | BS.length combined < 44 -> pure Nothing
      | otherwise -> do
          let salt     = BS.take 16 combined
              ivBS     = BS.take 12 (BS.drop 16 combined)
              tagBS    = BS.take 16 (BS.drop 28 combined)
              cipherBS = BS.drop 44 combined
          case Argon2.hash argon2idOptions (TE.encodeUtf8 keyText) salt 32 of
            CE.CryptoFailed _ -> pure Nothing
            CE.CryptoPassed keyBytes -> pure $ decryptAesGcm keyBytes ivBS pkV2Aad tagBS cipherBS

decryptPrivateKeyLegacy :: T.Text -> T.Text -> IO (Maybe T.Text)
decryptPrivateKeyLegacy keyText encText =
  case B64.decode (TE.encodeUtf8 encText) of
    Left _ -> pure Nothing
    Right combined
      | BS.length combined < 28 -> pure Nothing
      | otherwise ->
          let ivBS     = BS.take 12 combined
              tagBS    = BS.take 16 (BS.drop 12 combined)
              cipherBS = BS.drop 28 combined
              keyBytes = deriveKeyLegacy (TE.encodeUtf8 keyText)
          in  pure $ decryptAesGcm keyBytes ivBS BS.empty tagBS cipherBS

decryptAesGcm :: BS.ByteString -> BS.ByteString -> BS.ByteString -> BS.ByteString -> BS.ByteString -> Maybe T.Text
decryptAesGcm keyBytes ivBS aad tagBS cipherBS =
  case CT.cipherInit keyBytes of
    CE.CryptoFailed _ -> Nothing
    CE.CryptoPassed (aes :: AES.AES256) ->
      case CT.aeadInit CT.AEAD_GCM aes ivBS of
        CE.CryptoFailed _ -> Nothing
        CE.CryptoPassed aead ->
          let tag = CT.AuthTag (BA.convert tagBS)
          in  case CT.aeadSimpleDecrypt aead aad cipherBS tag of
                Nothing  -> Nothing
                Just dec -> either (const Nothing) Just (TE.decodeUtf8' dec)

argon2idOptions :: Argon2.Options
argon2idOptions = Argon2.Options
  { Argon2.iterations  = 3
  , Argon2.memory      = 65536
  , Argon2.parallelism = 1
  , Argon2.variant     = Argon2.Argon2id
  , Argon2.version     = Argon2.Version13
  }

argon2iLegacyOptions :: Argon2.Options
argon2iLegacyOptions = Argon2.Options
  { Argon2.iterations  = 3
  , Argon2.memory      = 65536
  , Argon2.parallelism = 1
  , Argon2.variant     = Argon2.Argon2i
  , Argon2.version     = Argon2.Version13
  }

deriveKeyV2 :: BS.ByteString -> BS.ByteString -> IO BS.ByteString
deriveKeyV2 password salt =
  case Argon2.hash argon2idOptions password salt 32 of
    CE.CryptoFailed _ -> ioError $ userError "Falha ao derivar chave de criptografia"
    CE.CryptoPassed h -> pure h

deriveKeyLegacy :: BS.ByteString -> BS.ByteString
deriveKeyLegacy password =
  let salt = BS.take 16 (appPepper <> password)
  in  case Argon2.hash argon2iLegacyOptions password salt 32 of
        CE.CryptoFailed _ -> error "Falha ao derivar chave de criptografia"
        CE.CryptoPassed h -> h

hashPassword :: T.Text -> IO T.Text
hashPassword password = do
  salt <- generateRandomBytes 16
  case Argon2.hash argon2idOptions (TE.encodeUtf8 password) salt 32 of
    CE.CryptoFailed _ -> ioError $ userError "Falha ao calcular hash da senha"
    CE.CryptoPassed hash ->
      pure $ pwV2Prefix <> TE.decodeUtf8 (B64.encode salt <> BS8.pack ":" <> B64.encode hash)

verifyPassword :: T.Text -> T.Text -> Bool
verifyPassword password storedHash =
  case T.stripPrefix pwV2Prefix storedHash of
    Just rest -> verifyWithOptions argon2idOptions password rest
    Nothing   -> verifyWithOptions argon2iLegacyOptions password storedHash

verifyWithOptions :: Argon2.Options -> T.Text -> T.Text -> Bool
verifyWithOptions opts password encoded =
  case BS8.split ':' (TE.encodeUtf8 encoded) of
    [saltB64, hashB64] ->
      case (B64.decode saltB64, B64.decode hashB64) of
        (Right salt, Right expected)
          | BS.length salt == 16 && BS.length expected == 32 ->
              case Argon2.hash opts (TE.encodeUtf8 password) salt 32 of
                CE.CryptoFailed _                        -> False
                CE.CryptoPassed (computed :: BS.ByteString) -> BA.constEq computed expected
        _ -> False
    _ -> False

-- ---------------------------------------------------------------------------
-- JWT (RFC 7519, HS256, JSON via Aeson, constant-time HMAC verification)
-- ---------------------------------------------------------------------------

data JwtHeader = JwtHeader
  { jhAlg :: !T.Text
  , jhTyp :: !T.Text
  }

instance FromJSON JwtHeader where
  parseJSON = withObject "JwtHeader" $ \v ->
    JwtHeader <$> v .: "alg" <*> v .: "typ"

data JwtClaims = JwtClaims
  { jcSub :: !T.Text
  , jcIss :: !T.Text
  , jcAud :: !T.Text
  , jcIat :: !Integer
  , jcNbf :: !Integer
  , jcExp :: !Integer
  }

instance FromJSON JwtClaims where
  parseJSON = withObject "JwtClaims" $ \v ->
    JwtClaims
      <$> v .: "sub"
      <*> v .: "iss"
      <*> v .: "aud"
      <*> v .: "iat"
      <*> v .: "nbf"
      <*> v .: "exp"

createJWT :: T.Text -> IO T.Text
createJWT userId = do
  secret <- loadJWTSecret
  now <- getPOSIXTime
  pure $ createJWTAt secret now userId

createJWTAt :: T.Text -> POSIXTime -> T.Text -> T.Text
createJWTAt secret now userId =
  let issued  = floor now :: Integer
      expires = issued + jwtTtlSeconds
      headerJson = LBS.toStrict $ encode $ object
        [ "alg" .= ("HS256" :: T.Text)
        , "typ" .= ("JWT" :: T.Text)
        ]
      payloadJson = LBS.toStrict $ encode $ object
        [ "sub" .= userId
        , "iss" .= jwtIssuer
        , "aud" .= jwtAudience
        , "iat" .= issued
        , "nbf" .= issued
        , "exp" .= expires
        ]
      headerB64    = B64URL.encodeUnpadded headerJson
      payloadB64   = B64URL.encodeUnpadded payloadJson
      signingInput = headerB64 <> BS8.pack "." <> payloadB64
      sigB64       = B64URL.encodeUnpadded $ hmacSha256 (TE.encodeUtf8 secret) signingInput
  in  TE.decodeUtf8 (signingInput <> BS8.pack "." <> sigB64)

validateJWT :: T.Text -> IO (Maybe T.Text)
validateJWT token = do
  secret <- loadJWTSecret
  now <- getPOSIXTime
  pure $ validateJWTAt secret now token

validateJWTAt :: T.Text -> POSIXTime -> T.Text -> Maybe T.Text
validateJWTAt secret now token =
  case T.splitOn "." token of
    [hTxt, pTxt, sTxt] -> do
      let hBS = TE.encodeUtf8 hTxt
          pBS = TE.encodeUtf8 pTxt
          sBS = TE.encodeUtf8 sTxt
          signingInput = hBS <> BS8.pack "." <> pBS
          expectedSig  = hmacSha256 (TE.encodeUtf8 secret) signingInput
      actualSig    <- either (const Nothing) Just (B64URL.decodeUnpadded sBS)
      headerBytes  <- either (const Nothing) Just (B64URL.decodeUnpadded hBS)
      payloadBytes <- either (const Nothing) Just (B64URL.decodeUnpadded pBS)
      header       <- either (const Nothing) Just (eitherDecodeStrict' headerBytes :: Either String JwtHeader)
      claims       <- either (const Nothing) Just (eitherDecodeStrict' payloadBytes :: Either String JwtClaims)
      let nowSecs = floor now :: Integer
      if jhAlg header == "HS256"
         && jhTyp header == "JWT"
         && BA.constEq expectedSig actualSig
         && jcIss claims == jwtIssuer
         && jcAud claims == jwtAudience
         && not (T.null (jcSub claims))
         && jcIat claims <= nowSecs
         && jcNbf claims <= nowSecs
         && jcExp claims > nowSecs
         && jcExp claims > jcIat claims
         && jcExp claims <= jcIat claims + jwtTtlSeconds
        then Just (jcSub claims)
        else Nothing
    _ -> Nothing

hmacSha256 :: BS.ByteString -> BS.ByteString -> BS.ByteString
hmacSha256 key msg =
  let ctx  = HMAC.initialize key :: HMAC.Context SHA256
      ctx' = HMAC.update ctx msg
  in  BA.convert (HMAC.finalize ctx' :: HMAC.HMAC SHA256)

hmacSha1 :: BS.ByteString -> BS.ByteString -> BS.ByteString
hmacSha1 key msg =
  let ctx  = HMAC.initialize key :: HMAC.Context SHA1
      ctx' = HMAC.update ctx msg
  in  BA.convert (HMAC.finalize ctx' :: HMAC.HMAC SHA1)

-- ---------------------------------------------------------------------------
-- TOTP (RFC 6238 / RFC 4226: Base32 secret, POSIX epoch, HMAC-SHA1, 6 digits)
-- ---------------------------------------------------------------------------

base32Alphabet :: BS.ByteString
base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

encodeBase32 :: BS.ByteString -> T.Text
encodeBase32 bs = T.pack $ go 0 0 (BS.unpack bs)
  where
    go :: Int -> Int -> [Word8] -> String
    go acc bits []
      | bits == 0 = []
      | otherwise =
          let idx = (acc `shiftL` (5 - bits)) .&. 0x1F
          in  [BS8.index base32Alphabet idx]
    go acc bits (b:rest) =
      let acc'  = (acc `shiftL` 8) .|. fromIntegral b
          bits' = bits + 8
      in  emit acc' bits' rest

    emit :: Int -> Int -> [Word8] -> String
    emit acc bits rest
      | bits >= 5 =
          let shiftAmt = bits - 5
              idx      = (acc `shiftR` shiftAmt) .&. 0x1F
              remAcc   = acc .&. ((1 `shiftL` shiftAmt) - 1)
          in  BS8.index base32Alphabet idx : emit remAcc shiftAmt rest
      | otherwise = go acc bits rest

decodeBase32 :: T.Text -> Maybe BS.ByteString
decodeBase32 txt =
  let cleaned = T.filter (\c -> c /= ' ' && c /= '-' && c /= '=') (T.map toUpper txt)
  in  if T.null cleaned
        then Nothing
        else BS.pack <$> go 0 0 (T.unpack cleaned)
  where
    charVal :: Char -> Maybe Int
    charVal c
      | c >= 'A' && c <= 'Z' = Just (fromEnum c - fromEnum 'A')
      | c >= '2' && c <= '7' = Just (fromEnum c - fromEnum '2' + 26)
      | otherwise            = Nothing

    go :: Int -> Int -> String -> Maybe [Word8]
    go _ _ [] = Just []
    go acc bits (c:rest) = do
      v <- charVal c
      let acc'  = (acc `shiftL` 5) .|. v
          bits' = bits + 5
      if bits' >= 8
        then do
          let shiftAmt = bits' - 8
              byteVal  = fromIntegral ((acc' `shiftR` shiftAmt) .&. 0xFF)
              remAcc   = acc' .&. ((1 `shiftL` shiftAmt) - 1)
          more <- go remAcc shiftAmt rest
          pure (byteVal : more)
        else go acc' bits' rest

generateTOTPSecret :: IO T.Text
generateTOTPSecret = encodeBase32 <$> generateRandomBytes 20

generateTOTPCodeAt :: T.Text -> POSIXTime -> Maybe T.Text
generateTOTPCodeAt secret now = do
  secretBytes <- decodeBase32 secret
  let epochSecs = floor now :: Int64
      timeStep  = epochSecs `div` 30
  pure $ generateTOTPCode secretBytes (fromIntegral timeStep)

verifyTOTP :: T.Text -> T.Text -> IO Bool
verifyTOTP secret code = do
  now <- getPOSIXTime
  pure $ verifyTOTPAt secret now code

verifyTOTPAt :: T.Text -> POSIXTime -> T.Text -> Bool
verifyTOTPAt secret now code
  | T.length code /= 6 || not (T.all isDigit code) = False
  | otherwise =
      case decodeBase32 secret of
        Nothing -> False
        Just secretBytes ->
          let epochSecs = floor now :: Int64
              timeStep  = epochSecs `div` 30
              codeBS    = TE.encodeUtf8 code
              check offset =
                let step = timeStep + offset
                in  step >= 0 && BA.constEq (TE.encodeUtf8 (generateTOTPCode secretBytes (fromIntegral step))) codeBS
          in  any check [-1, 0, 1]

generateTOTPCode :: BS.ByteString -> Word64 -> T.Text
generateTOTPCode secret timeStep =
  let counterBS = word64ToBS timeStep
      hmac      = hmacSha1 secret counterBS
      offset    = fromIntegral (BS.last hmac) .&. 0x0F :: Int
      binCode   = fromIntegral (BS.index hmac offset .&. 0x7F) * 16777216
                + fromIntegral (BS.index hmac (offset + 1)) * 65536
                + fromIntegral (BS.index hmac (offset + 2)) * 256
                + fromIntegral (BS.index hmac (offset + 3))
      code      = binCode `mod` 1000000 :: Int
      rendered  = show code
  in  T.pack $ replicate (6 - length rendered) '0' ++ rendered

word64ToBS :: Word64 -> BS.ByteString
word64ToBS n = BS.pack
  [ fromIntegral (n `shiftR` 56)
  , fromIntegral (n `shiftR` 48)
  , fromIntegral (n `shiftR` 40)
  , fromIntegral (n `shiftR` 32)
  , fromIntegral (n `shiftR` 24)
  , fromIntegral (n `shiftR` 16)
  , fromIntegral (n `shiftR` 8)
  , fromIntegral n
  ]

percentEncode :: T.Text -> T.Text
percentEncode = T.concatMap encodeByte . T.pack . BS8.unpack . TE.encodeUtf8
  where
    encodeByte c
      | isAlphaNum c || c `elem` ("-_.~" :: String) = T.singleton c
      | otherwise =
          let hex = map toUpper (showHex (fromEnum c) "")
          in  T.pack $ '%' : (if length hex == 1 then '0' : hex else hex)

totpUri :: T.Text -> T.Text -> T.Text
totpUri secret email =
  T.concat
    [ "otpauth://totp/HaskellWallet:"
    , percentEncode email
    , "?secret=", secret
    , "&issuer=HaskellWallet&algorithm=SHA1&digits=6&period=30"
    ]

generateRandomBase64 :: Int -> IO T.Text
generateRandomBase64 n = do
  bytes <- generateRandomBytes n
  pure $ TE.decodeUtf8 (B64.encode bytes)

generateRandomBytes :: Int -> IO BS.ByteString
generateRandomBytes n
  | n < 0     = ioError $ userError "Quantidade de bytes invalida"
  | otherwise = Random.getRandomBytes n
