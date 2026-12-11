module SecurityMiddleware
  ( RateLimiter
  , newRateLimiter
  , securityHeadersMiddleware
  , rateLimitMiddleware
  , cookieAuthMiddleware
  , sessionCookieName
  , buildSessionCookie
  , clearSessionCookie
  ) where

import Control.Concurrent.STM (TVar, newTVarIO, atomically, readTVar, writeTVar)
import Data.ByteString (ByteString)
import qualified Data.ByteString as BS
import qualified Data.ByteString.Char8 as BS8
import qualified Data.Map.Strict as Map
import Data.Text (Text)
import Data.Time.Clock.POSIX (POSIXTime, getPOSIXTime)
import Network.HTTP.Types
  ( Header
  , HeaderName
  , hAuthorization
  , hContentType
  , hCookie
  , status429
  )
import Network.Wai
  ( Middleware
  , Request
  , mapResponseHeaders
  , pathInfo
  , remoteHost
  , requestHeaders
  , requestMethod
  , responseLBS
  )

sessionCookieName :: ByteString
sessionCookieName = "hw_session"

buildSessionCookie :: Bool -> Text -> Text
buildSessionCookie isSecure token =
  "hw_session=" <> token <> "; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400"
    <> if isSecure then "; Secure" else ""

clearSessionCookie :: Bool -> Text
clearSessionCookie isSecure =
  "hw_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0"
    <> if isSecure then "; Secure" else ""

-- | Adds standard security headers to every HTTP response.
securityHeadersMiddleware :: Middleware
securityHeadersMiddleware app req respond =
  app req $ \res -> respond (mapResponseHeaders applyHeaders res)
  where
    applyHeaders existing = foldr insertIfMissing existing defaultSecurityHeaders
    insertIfMissing hdr@(name, _) acc
      | any ((== name) . fst) acc = acc
      | otherwise                 = hdr : acc

defaultSecurityHeaders :: [Header]
defaultSecurityHeaders =
  [ ("X-Content-Type-Options", "nosniff")
  , ("X-Frame-Options", "DENY")
  , ("Referrer-Policy", "no-referrer")
  , ("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
  , ("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  , ( "Content-Security-Policy"
    , "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    )
  ]

-- | Reads the HttpOnly session cookie and promotes it to an Authorization Bearer header
-- when no explicit Authorization header is present.
cookieAuthMiddleware :: Middleware
cookieAuthMiddleware app req respond =
  case lookup hAuthorization (requestHeaders req) of
    Just _  -> app req respond
    Nothing ->
      case lookup hCookie (requestHeaders req) >>= extractCookieValue sessionCookieName of
        Just token | not (BS.null token) ->
          let authHdr = (hAuthorization, "Bearer " <> token)
              req'    = req { requestHeaders = authHdr : requestHeaders req }
          in  app req' respond
        _ -> app req respond

extractCookieValue :: ByteString -> ByteString -> Maybe ByteString
extractCookieValue target rawHeader =
  let pairs = map (BS8.dropWhile (== ' ')) (BS8.split ';' rawHeader)
      matchPair p =
        let (k, rest) = BS8.break (== '=') p
        in  if k == target && not (BS.null rest)
              then Just (BS8.drop 1 rest)
              else Nothing
  in  firstJust matchPair pairs
  where
    firstJust _ []     = Nothing
    firstJust f (x:xs) = case f x of
      Just v  -> Just v
      Nothing -> firstJust f xs

-- | Sliding-window in-memory rate limiter for API routes.
newtype RateLimiter = RateLimiter (TVar (Map.Map (ByteString, ByteString) [POSIXTime]))

newRateLimiter :: IO RateLimiter
newRateLimiter = RateLimiter <$> newTVarIO Map.empty

rateLimitMiddleware :: RateLimiter -> Middleware
rateLimitMiddleware (RateLimiter tv) app req respond =
  case classifyRequest req of
    Nothing -> app req respond
    Just (bucket, limit, windowSecs) -> do
      now <- getPOSIXTime
      let clientIp = extractClientIp req
          key      = (bucket, clientIp)
          cutoff   = now - windowSecs
      allowed <- atomically $ do
        m <- readTVar tv
        let recent = filter (> cutoff) (Map.findWithDefault [] key m)
        if length recent >= limit
          then pure False
          else do
            let updated = Map.insert key (now : recent) m
                pruned  = if Map.size updated > 500
                            then Map.filter (any (> cutoff)) updated
                            else updated
            writeTVar tv pruned
            pure True
      if allowed
        then app req respond
        else respond $ responseLBS
               status429
               [ (hContentType, "application/json")
               , ("Retry-After", "60")
               ]
               "{\"error\":\"Muitas tentativas. Aguarde um minuto e tente novamente.\"}"

classifyRequest :: Request -> Maybe (ByteString, Int, POSIXTime)
classifyRequest req =
  case (requestMethod req, pathInfo req) of
    ("POST", ["api", "auth", "login"])          -> Just ("auth", 10, 60)
    ("POST", ["api", "auth", "register"])       -> Just ("auth", 10, 60)
    ("POST", ["api", "users", _, "totp", _])    -> Just ("auth", 10, 60)
    ("POST", ["api", "users", _, "password"])   -> Just ("auth", 10, 60)
    ("POST", ["api", "wallets", _, "send"])     -> Just ("auth", 10, 60)
    ("POST", ["api", "transfers"])              -> Just ("auth", 10, 60)
    (_, "api" : _)                              -> Just ("api", 120, 60)
    _                                           -> Nothing

extractClientIp :: Request -> ByteString
extractClientIp req =
  case lookup ("X-Forwarded-For" :: HeaderName) (requestHeaders req) of
    Just xff ->
      let firstIp = BS8.takeWhile (/= ',') xff
          trimmed = BS8.dropWhile (== ' ') firstIp
      in  if BS.null trimmed then fallbackIp else trimmed
    Nothing -> fallbackIp
  where
    fallbackIp = BS8.pack (show (remoteHost req))
