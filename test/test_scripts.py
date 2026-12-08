#!/usr/bin/env python3
"""Offline unit tests for scripts/send_transaction.py (zero network calls)."""
import importlib.util
import json
import pathlib
import subprocess
import sys
import unittest

SCRIPT_PATH = pathlib.Path(__file__).resolve().parent.parent / "scripts" / "send_transaction.py"


def load_module():
    spec = importlib.util.spec_from_file_location("send_transaction", SCRIPT_PATH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class TestSendTransaction(unittest.TestCase):
    def setUp(self):
        self.mod = load_module()
        # Deterministic test-only private key (1)
        self.privkey = "0000000000000000000000000000000000000000000000000000000000000001"
        from base58 import b58encode_check

        pub = self.mod.privkey_to_compressed_pubkey(self.privkey)
        pkh = self.mod.hash160(pub)
        self.mainnet_sender = b58encode_check(b"\x00" + pkh).decode()
        self.testnet_sender = b58encode_check(b"\x6f" + pkh).decode()

    def test_bech32_segwit_mainnet_and_testnet(self):
        mainnet_script = self.mod.recipient_to_script_pubkey(
            "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "mainnet"
        )
        self.assertEqual(len(mainnet_script), 22)
        self.assertEqual(mainnet_script[:2], b"\x00\x14")

        testnet_script = self.mod.recipient_to_script_pubkey(
            "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", "testnet"
        )
        self.assertEqual(len(testnet_script), 22)
        self.assertEqual(testnet_script[:2], b"\x00\x14")

        with self.assertRaises(ValueError):
            self.mod.recipient_to_script_pubkey(
                "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx", "mainnet"
            )

    def test_p2sh_and_p2pkh_recipients(self):
        p2pkh = self.mod.recipient_to_script_pubkey("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa", "mainnet")
        self.assertEqual(len(p2pkh), 25)
        self.assertTrue(p2pkh.startswith(b"\x76\xa9\x14"))

        p2sh = self.mod.recipient_to_script_pubkey("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", "mainnet")
        self.assertEqual(len(p2sh), 23)
        self.assertTrue(p2sh.startswith(b"\xa9\x14"))

    def test_dynamic_fee_selection_and_dry_run_signing(self):
        utxos = [
            {"txid": "aa" * 32, "vout": 0, "value": 50000},
            {"txid": "bb" * 32, "vout": 1, "value": 100000},
        ]
        payload = {
            "privateKey": self.privkey,
            "senderAddress": self.mainnet_sender,
            "recipient": "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
            "amountBtc": 0.0005,
            "feeRateSatVbyte": 5,
            "network": "mainnet",
            "dryRun": True,
            "utxos": utxos,
        }
        proc = subprocess.run(
            [sys.executable, str(SCRIPT_PATH)],
            input=json.dumps(payload),
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        out = json.loads(proc.stdout)
        self.assertEqual(len(out["txHash"]), 64)
        self.assertTrue(len(out["rawHex"]) > 100)

    def test_sender_address_mismatch_rejected(self):
        utxos = [{"txid": "aa" * 32, "vout": 0, "value": 100000}]
        with self.assertRaises(ValueError):
            self.mod.build_and_sign(
                self.privkey,
                "1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa",
                "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
                50000,
                5,
                utxos,
                network="mainnet",
            )

    def test_testnet_dry_run_signing(self):
        utxos = [{"txid": "cc" * 32, "vout": 0, "value": 100000}]
        raw_hex = self.mod.build_and_sign(
            self.privkey,
            self.testnet_sender,
            "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
            20000,
            2,
            utxos,
            network="testnet",
        )
        self.assertTrue(len(raw_hex) > 100)


if __name__ == "__main__":
    unittest.main()
