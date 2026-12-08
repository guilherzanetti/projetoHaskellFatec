module WalletService
  ( generateWallet
  , importWallet
  , fetchBalance
  , fetchTransactions
  , fetchFeeEstimate
  , sendBitcoin
  , fetchPrice
  , fetchConsolidatedBalance
  , blockstreamBaseUrl
  , isValidBitcoinAddress
  ) where

import WalletTypes
import Data.Aeson (eitherDecode, encode, object, (.=), Value)
import qualified Data.ByteString.Lazy       as LBS
import qualified Data.ByteString.Lazy.Char8 as LBSC
import Data.Char (isAlphaNum)
import Data.Text (Text)
import qualified Data.Text as T
import qualified Data.Map.Strict as Map
import Data.Maybe (fromMaybe)
import System.Exit (ExitCode(..))
import System.Process (readProcessWithExitCode)
import Network.HTTP.Simple (parseRequest, httpLBS, getResponseBody, getResponseStatusCode, Response)
import Control.Exception (try, SomeException)

blockstreamBaseUrl :: Text -> String
blockstreamBaseUrl net =
  case T.toLower (T.strip net) of
    "testnet4" -> "https://blockstream.info/testnet4/api"
    "testnet"  -> "https://blockstream.info/testnet/api"
    _          -> "https://blockstream.info/api"

isValidBitcoinAddress :: Text -> Text -> Bool
isValidBitcoinAddress net rawAddr =
  let addr = T.strip rawAddr
      len  = T.length addr
      normNet   = T.toLower (T.strip net)
      isTestnet = normNet == "testnet" || normNet == "testnet4"
      validBase58Chars = T.all (`elem` ("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz" :: String))
      validBech32Chars = T.all (\c -> isAlphaNum c && c `notElem` ("1bioBIO" :: String))
  in  if isTestnet
        then ( (T.isPrefixOf "m" addr || T.isPrefixOf "n" addr || T.isPrefixOf "2" addr)
               && len >= 26 && len <= 35 && validBase58Chars addr )
          || ( T.isPrefixOf "tb1" (T.toLower addr)
               && len >= 14 && len <= 90 && validBech32Chars (T.drop 3 addr) )
        else ( (T.isPrefixOf "1" addr || T.isPrefixOf "3" addr)
               && len >= 26 && len <= 35 && validBase58Chars addr )
          || ( T.isPrefixOf "bc1" (T.toLower addr)
               && len >= 14 && len <= 90 && validBech32Chars (T.drop 3 addr) )

generateWallet :: FilePath -> Text -> FilePath -> IO (Either String GeneratedWallet)
generateWallet pythonBin network scriptPath =
  runGeneratorScript pythonBin scriptPath . LBSC.unpack . encode $
    object ["network" .= network]

importWallet :: FilePath -> Text -> FilePath -> Text -> IO (Either String GeneratedWallet)
importWallet pythonBin network scriptPath mnemonic =
  runGeneratorScript pythonBin scriptPath . LBSC.unpack . encode $
    object ["mnemonic" .= mnemonic, "network" .= network]

fetchBalance :: Text -> Text -> IO (Either String BalanceResponse)
fetchBalance network address = do
  body <- httpGet $ blockstreamBaseUrl network <> "/address/" <> T.unpack address
  case body of
    Left  err   -> pure (Left err)
    Right body' ->
      case eitherDecode body' of
        Left  err                 -> pure . Left $ "Balance parse error: " <> err
        Right (BsResponse ch mem) ->
          let conf   = bsFunded ch  - bsSpent ch
              unconf = bsFunded mem - bsSpent mem
              toBtc  = (/ 1.0e8) . fromIntegral
          in  pure . Right $ BalanceResponse address conf unconf (toBtc conf) (toBtc unconf)

fetchTransactions :: Text -> Text -> IO (Either String Value)
fetchTransactions network address = do
  body <- httpGet $ blockstreamBaseUrl network <> "/address/" <> T.unpack address <> "/txs"
  case body of
    Left  err   -> pure (Left err)
    Right body' ->
      case eitherDecode body' of
        Left  err -> pure . Left $ "Transactions parse error: " <> err
        Right v   -> pure (Right v)

fetchFeeEstimate :: Text -> IO (Either String FeeEstimate)
fetchFeeEstimate network = do
  body <- httpGet $ blockstreamBaseUrl network <> "/fee-estimates"
  case body of
    Left  err   -> pure (Left err)
    Right body' ->
      case eitherDecode body' :: Either String (Map.Map T.Text Double) of
        Left err -> pure . Left $ "Fee parse error: " <> err
        Right m ->
          let get k = max 1.0 (fromMaybe 1.0 (Map.lookup k m))
          in pure . Right $ FeeEstimate
               (get "144")
               (get "504")
               (get "1008")

sendBitcoin
  :: FilePath
  -> Text
  -> FilePath
  -> Text
  -> Text
  -> Text
  -> Double
  -> Int
  -> IO (Either String Text)
sendBitcoin pythonBin network scriptPath pk senderAddr recipient amtBtc feeRate = do
  let inputJson = LBSC.unpack . encode $ object
        [ "privateKey"      .= pk
        , "senderAddress"   .= senderAddr
        , "recipient"       .= recipient
        , "amountBtc"       .= amtBtc
        , "feeRateSatVbyte" .= feeRate
        , "network"         .= network
        ]
  result <- try (readProcessWithExitCode pythonBin [scriptPath] inputJson)
    :: IO (Either SomeException (ExitCode, String, String))
  case result of
    Left err -> pure . Left $ "Erro ao executar script de transacao: " <> show err
    Right (exitCode, outStr, errStr) ->
      case parseScriptError outStr errStr of
        Just msg | exitCode /= ExitSuccess -> pure (Left msg)
        _ ->
          case eitherDecode (LBSC.pack outStr) of
            Left err ->
              case parseScriptError outStr errStr of
                Just msg -> pure (Left msg)
                Nothing  -> pure . Left $ "Parse error: " <> err
            Right res ->
              case (ssrTxHash res, ssrError res) of
                (Just h, _) -> pure (Right h)
                (_, Just e) -> pure (Left (T.unpack e))
                _           -> pure . Left $ "Unexpected script output"

fetchPrice :: IO (Either String Double)
fetchPrice = do
  body <- httpGet "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl"
  case body of
    Left err    -> pure (Left err)
    Right body' ->
      case eitherDecode body' :: Either String (Map.Map T.Text (Map.Map T.Text Double)) of
        Left err -> pure . Left $ "Price parse error: " <> err
        Right m  -> case Map.lookup "bitcoin" m >>= Map.lookup "brl" of
          Nothing    -> pure . Left $ "Price not found"
          Just price -> pure (Right price)

fetchConsolidatedBalance :: (Text -> IO (Either String BalanceResponse)) -> [Text] -> IO (Either String ConsolidatedBalance)
fetchConsolidatedBalance getBal addresses = do
  results <- mapM getBal addresses
  let errs  = [e | Left e <- results]
      bals  = [b | Right b <- results]
      totalBtc = sum (map brConfirmedBtc bals)
  priceResult <- fetchPrice
  let (priceAvailable, totalBrl) = case priceResult of
        Right p -> (True, totalBtc * p)
        Left _  -> (False, 0.0)
  pure . Right $ ConsolidatedBalance
    { cbTotalBtc           = totalBtc
    , cbTotalBrl           = totalBrl
    , cbWallets            = length addresses
    , cbUnavailableWallets = length errs
    , cbPriceAvailable     = priceAvailable
    }

runGeneratorScript :: FilePath -> FilePath -> String -> IO (Either String GeneratedWallet)
runGeneratorScript pythonBin scriptPath stdin_ = do
  result <- try (readProcessWithExitCode pythonBin [scriptPath] stdin_)
    :: IO (Either SomeException (ExitCode, String, String))
  case result of
    Left err -> pure . Left $ "Erro ao executar script: " <> show err
    Right (exitCode, outStr, errStr) ->
      if exitCode /= ExitSuccess
        then pure . Left $ fromMaybe ("Script falhou com codigo " <> show exitCode) (parseScriptError outStr errStr)
        else case eitherDecode (LBSC.pack outStr) of
          Left err -> pure . Left $ "Parse error: " <> err
          Right gw -> pure (Right gw)

parseScriptError :: String -> String -> Maybe String
parseScriptError outStr errStr =
  tryDecode outStr <|> tryDecode errStr
  where
    tryDecode s =
      case eitherDecode (LBSC.pack s) :: Either String SendScriptResult of
        Right res -> T.unpack <$> ssrError res
        Left _    -> Nothing
    (<|>) (Just a) _ = Just a
    (<|>) Nothing  b = b

httpGet :: String -> IO (Either String LBS.ByteString)
httpGet url = do
  result <- try (parseRequest url >>= httpLBS)
    :: IO (Either SomeException (Response LBS.ByteString))
  case result of
    Left err ->
      pure . Left $ "Network error: " <> show err
    Right response ->
      let status = getResponseStatusCode response
      in if status >= 200 && status < 300
           then pure . Right $ getResponseBody response
           else pure . Left $ "External API HTTP " <> show status
