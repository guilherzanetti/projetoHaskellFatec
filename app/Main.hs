module Main where

import Servant
import Network.Wai.Handler.Warp (run)
import Network.Wai (Application, pathInfo)
import Network.Wai.Application.Static (staticApp, defaultWebAppSettings)
import Data.Aeson (ToJSON)
import GHC.Generics (Generic)
import System.Directory (doesDirectoryExist)
import System.Environment (getEnv, lookupEnv)
import qualified LocalStore (newLocalStore)
import qualified DatabaseStore (newDatabaseStore)
import Handlers (AppAPI, Config(..), walletServer)
import Data.Proxy (Proxy(..))
import qualified Data.Text as T
import Text.Read (readMaybe)
import Crypto (loadJWTSecret)
import SecurityMiddleware
  ( newRateLimiter
  , securityHeadersMiddleware
  , rateLimitMiddleware
  , cookieAuthMiddleware
  )

data PingResponse = PingResponse { message :: String, status :: String }
  deriving (Show, Generic, ToJSON)

data ServerInfo = ServerInfo
  { name      :: String
  , ghc       :: String
  , network   :: String
  , endpoints :: [String]
  } deriving (Show, Generic, ToJSON)

type CoreAPI =
  "api" :>
  (    "ping" :> Get '[JSON] PingResponse
  :<|> "info" :> Get '[JSON] ServerInfo
  )

coreServer :: String -> Server CoreAPI
coreServer net = pingH :<|> infoH
  where
    pingH = pure $ PingResponse "pong" "ok"
    infoH = pure $ ServerInfo
      { name    = "Haskell Bitcoin Wallet API"
      , ghc     = "9.12.4"
      , network = net
      , endpoints =
          [ "POST   /api/auth/register"
          , "POST   /api/auth/login"
          , "POST   /api/auth/logout"
          , "GET    /api/auth/me"
          , "POST   /api/wallets"
          , "POST   /api/wallets/import"
          , "POST   /api/wallets/import-watch"
          , "GET    /api/wallets/fee-estimate"
          , "GET    /api/wallets"
          , "GET    /api/wallets/consolidated"
          , "GET    /api/wallets/price"
          , "GET    /api/wallets/price-history"
          , "GET    /api/wallets/:id/balance"
          , "GET    /api/wallets/:id/transactions"
          , "POST   /api/wallets/:id/send"
          , "PUT    /api/wallets/:id/tags"
          , "DELETE /api/wallets/:id"
          , "POST   /api/transfers"
          , "GET    /api/transfers"
          , "GET    /api/users/:userId/contacts"
          , "POST   /api/users/:userId/contacts"
          , "DELETE /api/users/:userId/contacts/:contactId"
          , "GET    /api/users/:userId/notes"
          , "POST   /api/users/:userId/notes"
          , "DELETE /api/users/:userId/notes/:noteId"
          , "POST   /api/users/:userId/totp/setup"
          , "POST   /api/users/:userId/totp/enable"
          , "POST   /api/users/:userId/password"
          , "POST   /api/users/:userId/username"
          ]
      }

type FullAPI = CoreAPI :<|> AppAPI

-- Combina a API Haskell com o servidor de arquivos estaticos do React
combinedApp :: Application -> Application -> Application
combinedApp apiApp staticApp_ req respond =
  case pathInfo req of
    ("api":_) -> apiApp req respond
    []        -> staticApp_ (req { pathInfo = ["index.html"] }) respond
    _         -> staticApp_ req respond

resolveStaticDir :: IO FilePath
resolveStaticDir = do
  mEnv <- lookupEnv "STATIC_DIR"
  case mEnv of
    Just dir | not (null dir) -> pure dir
    _ -> do
      hasAppDist <- doesDirectoryExist "/app/dist"
      if hasAppDist then pure "/app/dist" else pure "client/dist"

main :: IO ()
main = do
  _ <- loadJWTSecret
  mode <- lookupEnv "STORAGE_MODE"
  portEnv <- lookupEnv "PORT"
  netEnv <- lookupEnv "BITCOIN_NETWORK"
  pythonBinEnv <- lookupEnv "PYTHON_BIN"
  staticDir <- resolveStaticDir

  let port      = maybe 10000 id (portEnv >>= readMaybe)
      net       = case fmap (T.toLower . T.strip . T.pack) netEnv of
                    Just "testnet" -> "testnet"
                    _              -> "mainnet"
      pythonBin = maybe "python3" id pythonBinEnv

  store <- case mode of
    Just "database" -> do
      connStr <- getEnv "DATABASE_URL"
      DatabaseStore.newDatabaseStore connStr
    _ -> do
      dbPath <- maybe "local_data.db" id <$> lookupEnv "SQLITE_PATH"
      LocalStore.newLocalStore dbPath

  limiter <- newRateLimiter
  let cfg = Config
        { cfgGenerateScript = "scripts/generate_wallet.py"
        , cfgImportScript   = "scripts/import_wallet.py"
        , cfgSendScript     = "scripts/send_transaction.py"
        , cfgPythonBin      = pythonBin
        , cfgNetwork        = net
        }
      apiApp     = serve (Proxy :: Proxy FullAPI)
                     (coreServer (T.unpack net) :<|> walletServer store cfg)
      staticApp_ = staticApp (defaultWebAppSettings staticDir)
      app        = securityHeadersMiddleware
                 . rateLimitMiddleware limiter
                 . cookieAuthMiddleware
                 $ combinedApp apiApp staticApp_

  putStrLn "=================================================="
  putStrLn "  Haskell Bitcoin Wallet API  v3.1"
  putStrLn $ "  Listening on port " ++ show port
  putStrLn $ "  Storage: " ++ if mode == Just "database" then "PostgreSQL" else "SQLite"
  putStrLn $ "  Network: " ++ T.unpack net
  putStrLn $ "  Static:  " ++ staticDir
  putStrLn "=================================================="
  run port app
