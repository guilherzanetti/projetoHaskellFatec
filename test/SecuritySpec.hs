module SecuritySpec (spec) where

import Test.Hspec
import Servant (serve)
import Data.Proxy (Proxy(..))
import Data.Aeson (encode, object, (.=))
import qualified Data.ByteString as BS
import qualified Data.ByteString.Char8 as BS8
import qualified Data.ByteString.Lazy as LBS
import Data.Text (Text)
import Control.Monad (replicateM_)
import Network.HTTP.Types (HeaderName, hContentType, hCookie, statusCode)
import Network.Wai (Application, defaultRequest, requestHeaders, requestMethod)
import Network.Wai.Test (SRequest(..), SResponse, runSession, setPath, simpleHeaders, simpleStatus, srequest)

import Crypto (hashPassword)
import Handlers (AppAPI, Config(..), walletServer)
import qualified LocalStore
import SecurityMiddleware
import UserTypes (User(..))
import WalletStore (AppStore(..))

spec :: Spec
spec = before fixture $ do
  describe "security headers middleware" $ do
    it "attaches CSP, nosniff, DENY frame and referrer headers" $ \app -> do
      res <- sendReq app "GET" "/api/wallets" [] ""
      let hdrs = simpleHeaders res
      lookup "X-Content-Type-Options" hdrs `shouldBe` Just "nosniff"
      lookup "X-Frame-Options" hdrs `shouldBe` Just "DENY"
      lookup "Referrer-Policy" hdrs `shouldBe` Just "no-referrer"
      lookup "Content-Security-Policy" hdrs `shouldSatisfy` (/= Nothing)

  describe "HttpOnly cookie session flow" $ do
    it "sets HttpOnly cookie on login, authenticates /api/auth/me and clears on logout" $ \app -> do
      let loginBody = encode $ object
            [ "email"    .= ("alice@example.com" :: Text)
            , "password" .= ("correct-password" :: Text)
            ]
      loginRes <- sendReq app "POST" "/api/auth/login" [(hContentType, "application/json")] loginBody
      statusCode (simpleStatus loginRes) `shouldBe` 200
      let mSetCookie = lookup "Set-Cookie" (simpleHeaders loginRes)
      mSetCookie `shouldSatisfy` (/= Nothing)
      let setCookie = maybe "" id mSetCookie
      BS.isInfixOf "HttpOnly" setCookie `shouldBe` True
      BS.isInfixOf "SameSite=Lax" setCookie `shouldBe` True
      let cookiePair = BS8.takeWhile (/= ';') setCookie

      meRes <- sendReq app "GET" "/api/auth/me" [(hCookie, cookiePair)] ""
      statusCode (simpleStatus meRes) `shouldBe` 200

      walletsRes <- sendReq app "GET" "/api/wallets" [(hCookie, cookiePair)] ""
      statusCode (simpleStatus walletsRes) `shouldBe` 200

      logoutRes <- sendReq app "POST" "/api/auth/logout" [(hCookie, cookiePair)] ""
      statusCode (simpleStatus logoutRes) `shouldBe` 200
      let clearHdr = maybe "" id (lookup "Set-Cookie" (simpleHeaders logoutRes))
      BS.isInfixOf "Max-Age=0" clearHdr `shouldBe` True

  describe "rate limiting middleware" $ do
    it "returns 429 after exceeding strict auth limit for the same IP" $ \app -> do
      let badLogin = encode $ object
            [ "email"    .= ("alice@example.com" :: Text)
            , "password" .= ("wrong-password" :: Text)
            ]
          hdrs = [(hContentType, "application/json"), ("X-Forwarded-For", "203.0.113.42")]
      replicateM_ 10 $ do
        res <- sendReq app "POST" "/api/auth/login" hdrs badLogin
        statusCode (simpleStatus res) `shouldBe` 401
      blocked <- sendReq app "POST" "/api/auth/login" hdrs badLogin
      statusCode (simpleStatus blocked) `shouldBe` 429
      lookup "Retry-After" (simpleHeaders blocked) `shouldBe` Just "60"

fixture :: IO Application
fixture = do
  store <- LocalStore.newLocalStore ":memory:"
  pwHash <- hashPassword "correct-password"
  storeRegisterUser store (User "alice" "alice@example.com" (Just "Alice") pwHash Nothing False)
  limiter <- newRateLimiter
  let cfg = Config "scripts/generate_wallet.py" "scripts/import_wallet.py" "scripts/send_transaction.py" "python3" "testnet"
      api = serve (Proxy :: Proxy AppAPI) (walletServer store cfg)
  pure $ securityHeadersMiddleware . rateLimitMiddleware limiter . cookieAuthMiddleware $ api

sendReq :: Application -> BS.ByteString -> BS.ByteString -> [(HeaderName, BS.ByteString)] -> LBS.ByteString -> IO SResponse
sendReq app method path hdrs body =
  let req = setPath (defaultRequest { requestMethod = method, requestHeaders = hdrs }) path
  in  runSession (srequest (SRequest req body)) app
