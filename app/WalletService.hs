module WalletService
  ( generateWallet
  , importWallet
  , fetchBalance
  , fetchTransactions
  , fetchFeeEstimate
  , sendBitcoin
  , fetchPrice
  , fetchPrices
  , fetchPriceHistory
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
blockstreamBaseUrl net
  | T.toLower (T.strip net) == "testnet" = "https://blockstream.info/testnet/api"
  | otherwise                            = "https://blockstream.info/api"

mempoolBaseUrl :: Text -> String
mempoolBaseUrl net
  | T.toLower (T.strip net) == "testnet" = "https://mempool.space/testnet/api"
  | otherwise                            = "https://mempool.space/api"

esploraUrls :: Text -> String -> [String]
esploraUrls net suffix =
  [ blockstreamBaseUrl net <> suffix
  , mempoolBaseUrl net <> suffix
  ]

httpGetFallback :: [String] -> IO (Either String LBS.ByteString)
httpGetFallback []     = pure (Left "Nenhum provedor blockchain disponivel")
httpGetFallback [u]    = httpGet u
httpGetFallback (u:us) = do
  res <- httpGet u
  case res of
    Right ok -> pure (Right ok)
    Left _   -> httpGetFallback us

isValidBitcoinAddress :: Text -> Text -> Bool
isValidBitcoinAddress net rawAddr =
  let addr = T.strip rawAddr
      len  = T.length addr
      isTestnet = T.toLower (T.strip net) == "testnet"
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
  body <- httpGetFallback $ esploraUrls network ("/address/" <> T.unpack address)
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
  body <- httpGetFallback $ esploraUrls network ("/address/" <> T.unpack address <> "/txs")
  case body of
    Left  err   -> pure (Left err)
    Right body' ->
      case eitherDecode body' of
        Left  err -> pure . Left $ "Transactions parse error: " <> err
        Right v   -> pure (Right v)

fetchFeeEstimate :: Text -> IO (Either String FeeEstimate)
fetchFeeEstimate network = do
  body <- httpGetFallback $ esploraUrls network "/fee-estimates"
  case body of
    Left  err   -> pure (Left err)
    Right body' ->
      case eitherDecode body' :: Either String (Map.Map T.Text Double) of
        Left  err -> pure . Left $ "Fee parse error: " <> err
        Right m   ->
          let get k = fromMaybe 10.0 (Map.lookup k m)
          in  pure . Right $ FeeEstimate (get "1") (get "6") (get "144")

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

fetchPrices :: IO (Either String PriceResponse)
fetchPrices = do
  body <- httpGet "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=brl,usd,eur"
  case body of
    Left err    -> pure (Left err)
    Right body' ->
      case eitherDecode body' :: Either String (Map.Map T.Text (Map.Map T.Text Double)) of
        Left err -> pure . Left $ "Price parse error: " <> err
        Right m  ->
          case Map.lookup "bitcoin" m of
            Nothing -> pure . Left $ "Price not found"
            Just cm ->
              case (Map.lookup "brl" cm, Map.lookup "usd" cm, Map.lookup "eur" cm) of
                (Just brl, Just usd, Just eur) -> pure . Right $ PriceResponse brl usd eur
                _ -> pure . Left $ "Currency price missing"

fetchPrice :: IO (Either String Double)
fetchPrice = fmap prBrl <$> fetchPrices

fetchPriceHistory :: Text -> Int -> IO (Either String PriceHistoryResponse)
fetchPriceHistory rawCurr rawDays = do
  let curr = case T.toLower (T.strip rawCurr) of
               "usd" -> "usd"
               "eur" -> "eur"
               _     -> "brl"
      days = if rawDays `elem` [1, 7, 30] then rawDays else 1
      url  = "https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency="
          <> T.unpack curr <> "&days=" <> show days
  body <- httpGet url
  case body of
    Left err    -> pure (Left err)
    Right body' ->
      case eitherDecode body' :: Either String (Map.Map T.Text [[Double]]) of
        Left err -> pure . Left $ "History parse error: " <> err
        Right m  ->
          case Map.lookup "prices" m of
            Nothing -> pure . Left $ "History prices missing"
            Just rows ->
              let pts = [ PricePoint ts price | [ts, price] <- rows ]
              in  pure . Right $ PriceHistoryResponse curr days pts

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
