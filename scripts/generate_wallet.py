#!/usr/bin/env python3
"""
Bitcoin BIP39/BIP44 wallet generator.
Reads optional JSON from stdin: {"network": "mainnet" | "testnet"}
Outputs JSON to stdout: {"mnemonic": "...", "address": "...", "privateKey": "..."}
"""
import json
import sys


def main() -> None:
    network = "testnet4"
    raw_in = sys.stdin.read().strip()
    if raw_in:
        try:
            payload = json.loads(raw_in)
            if isinstance(payload, dict):
                net = str(payload.get("network", "testnet4")).strip().lower()
                if net in ("mainnet", "testnet", "testnet4"):
                    network = net
        except json.JSONDecodeError as e:
            print(json.dumps({"error": f"Invalid input JSON: {e}"}))
            sys.exit(1)

    try:
        from hdwallet import BIP44HDWallet
        from hdwallet.cryptocurrencies import BitcoinMainnet, BitcoinTestnet
        from hdwallet.utils import generate_mnemonic
    except ImportError as e:
        error = f"Missing dependency: {e}. Run: pip install -r requirements.txt"
        print(json.dumps({"error": error}))
        sys.exit(1)

    try:
        mnemonic = generate_mnemonic(language="english", strength=128)
        is_testnet = network in ("testnet", "testnet4")
        crypto = BitcoinTestnet if is_testnet else BitcoinMainnet
        derivation_path = "m/44'/1'/0'/0/0" if is_testnet else "m/44'/0'/0'/0/0"

        wallet: BIP44HDWallet = BIP44HDWallet(cryptocurrency=crypto)
        wallet.from_mnemonic(mnemonic=mnemonic, language="english", passphrase="")
        wallet.clean_derivation()
        wallet.from_path(path=derivation_path)

        result = {
            "mnemonic": mnemonic,
            "address": wallet.address(),
            "privateKey": wallet.private_key(),
        }
        print(json.dumps(result))

    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
