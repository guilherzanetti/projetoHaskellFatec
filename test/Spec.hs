module Main (main) where

import Test.Hspec
import qualified CryptoSpec
import qualified P2PSpec
import qualified HandlerSpec
import qualified SecuritySpec
import Control.Exception (bracket)
import System.Environment (lookupEnv, setEnv, unsetEnv)

main :: IO ()
main = withTestSecret $ hspec $ do
  describe "Crypto" CryptoSpec.spec
  describe "P2P" P2PSpec.spec
  describe "HTTP security" HandlerSpec.spec
  describe "Security middleware & cookies" SecuritySpec.spec

withTestSecret :: IO a -> IO a
withTestSecret action = bracket (lookupEnv "JWT_SECRET") restore $ \_ -> do
  setEnv "JWT_SECRET" "test-only-secret-for-isolated-security-tests-12345"
  action
  where
    restore Nothing = unsetEnv "JWT_SECRET"
    restore (Just value) = setEnv "JWT_SECRET" value
