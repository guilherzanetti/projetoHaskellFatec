#!/usr/bin/env python3
"""
Import an existing Bitcoin wallet from a BIP39 mnemonic phrase.
Reads JSON from stdin: {"mnemonic": "word1 ... word12", "network": "mainnet" | "testnet"}
Writes JSON to stdout: {"mnemonic": "...", "address": "...", "privateKey": "..."}
"""
import json
import sys


def main() -> None:
    try:
        payload = json.loads(sys.stdin.read())
        mnemonic = payload.get("mnemonic", "").strip()
        network = str(payload.get("network", "mainnet")).strip().lower()
        if network not in ("mainnet", "testnet"):
            network = "mainnet"
    except (json.JSONDecodeError, AttributeError) as e:
        print(json.dumps({"error": f"Invalid input JSON: {e}"}))
        sys.exit(1)

    if not mnemonic:
        print(json.dumps({"error": "Mnemônico vazio"}))
        sys.exit(1)

    words = mnemonic.split()
    if len(words) not in (12, 15, 18, 21, 24):
        print(json.dumps({
            "error": f"Mnemônico inválido: {len(words)} palavras. Esperado: 12, 15, 18, 21 ou 24."
        }))
        sys.exit(1)

    try:
        from hdwallet import BIP44HDWallet
        from hdwallet.cryptocurrencies import BitcoinMainnet, BitcoinTestnet

        crypto = BitcoinTestnet if network == "testnet" else BitcoinMainnet
        derivation_path = "m/44'/1'/0'/0/0" if network == "testnet" else "m/44'/0'/0'/0/0"

        wallet: BIP44HDWallet = BIP44HDWallet(cryptocurrency=crypto)
        wallet.from_mnemonic(mnemonic=mnemonic, language="english", passphrase="")
        wallet.clean_derivation()
        wallet.from_path(path=derivation_path)

        print(json.dumps({
            "mnemonic": mnemonic,
            "address": wallet.address(),
            "privateKey": wallet.private_key(),
        }))
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
