#!/usr/bin/env python3
"""
Bitcoin P2PKH transaction builder and broadcaster.
Supports sending to P2PKH (1.../m.../n...), P2SH (3.../2...), and Bech32 SegWit (bc1q.../tb1q...)
recipients on both mainnet and testnet, with dynamic UTXO-based fee calculation.

Uses ONLY libraries already installed by hdwallet (ecdsa, base58).
No additional pip install needed.

Reads JSON from stdin:
  { "privateKey": "hex...", "senderAddress": "1...", "recipient": "bc1q...|1...|3...",
    "amountBtc": 0.001, "feeRateSatVbyte": 10, "network": "mainnet" | "testnet" }
Writes JSON to stdout:
  { "txHash": "abc123..." }  or  { "error": "message" }
"""
import hashlib
import json
import struct
import sys
import urllib.error
import urllib.request
from typing import List, Optional, Tuple
from base58 import b58decode_check
from ecdsa import SECP256k1, SigningKey
from ecdsa.util import sigencode_der_canonize

DUST_LIMIT = 546
MAX_FEE_RATE = 500
BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"


# ── Bitcoin primitives ────────────────────────────────────────────────────────

def hash256(b: bytes) -> bytes:
    return hashlib.sha256(hashlib.sha256(b).digest()).digest()


def hash160(b: bytes) -> bytes:
    return hashlib.new("ripemd160", hashlib.sha256(b).digest()).digest()


def varint(n: int) -> bytes:
    if n < 0xFD:
        return struct.pack("<B", n)
    if n <= 0xFFFF:
        return b"\xfd" + struct.pack("<H", n)
    if n <= 0xFFFFFFFF:
        return b"\xfe" + struct.pack("<I", n)
    return b"\xff" + struct.pack("<Q", n)


def p2pkh_script(pkh: bytes) -> bytes:
    """OP_DUP OP_HASH160 <20-byte pkh> OP_EQUALVERIFY OP_CHECKSIG"""
    return b"\x76\xa9\x14" + pkh + b"\x88\xac"


def p2sh_script(script_hash: bytes) -> bytes:
    """OP_HASH160 <20-byte hash> OP_EQUAL"""
    return b"\xa9\x14" + script_hash + b"\x87"


def segwit_script(witver: int, witprog: bytes) -> bytes:
    """OP_<witver> <len(witprog)> <witprog>"""
    opcode = 0x00 if witver == 0 else (0x50 + witver)
    return bytes([opcode, len(witprog)]) + witprog


# ── Bech32 / Bech32m decoder (BIP173 / BIP350) ───────────────────────────────

def _bech32_polymod(values: List[int]) -> int:
    gen = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
    chk = 1
    for v in values:
        b = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ v
        for i in range(5):
            chk ^= gen[i] if ((b >> i) & 1) else 0
    return chk


def _bech32_hrp_expand(hrp: str) -> List[int]:
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]


def _convertbits(data: List[int], frombits: int, tobits: int, pad: bool = True) -> Optional[List[int]]:
    acc = 0
    bits = 0
    ret: List[int] = []
    maxv = (1 << tobits) - 1
    max_acc = (1 << (frombits + tobits - 1)) - 1
    for value in data:
        if value < 0 or (value >> frombits):
            return None
        acc = ((acc << frombits) | value) & max_acc
        bits += frombits
        while bits >= tobits:
            bits -= tobits
            ret.append((acc >> bits) & maxv)
    if pad:
        if bits:
            ret.append((acc << (tobits - bits)) & maxv)
    elif bits >= frombits or ((acc << (tobits - bits)) & maxv):
        return None
    return ret


def decode_segwit_address(expected_hrp: str, addr: str) -> Optional[Tuple[int, bytes]]:
    if any(ord(x) < 33 or ord(x) > 126 for x in addr):
        return None
    if addr.lower() != addr and addr.upper() != addr:
        return None
    addr = addr.lower()
    pos = addr.rfind("1")
    if pos < 1 or pos + 7 > len(addr) or len(addr) > 90:
        return None
    hrp = addr[:pos]
    if hrp != expected_hrp:
        return None
    if not all(x in BECH32_CHARSET for x in addr[pos + 1:]):
        return None
    data = [BECH32_CHARSET.find(x) for x in addr[pos + 1:]]
    const = _bech32_polymod(_bech32_hrp_expand(hrp) + data)
    if const == 1:
        spec = "bech32"
    elif const == 0x2BC830A3:
        spec = "bech32m"
    else:
        return None
    witver = data[0]
    decoded = _convertbits(data[1:-6], 5, 8, False)
    if decoded is None or len(decoded) < 2 or len(decoded) > 40:
        return None
    if witver == 0 and (len(decoded) not in (20, 32) or spec != "bech32"):
        return None
    if witver > 0 and spec != "bech32m":
        return None
    if witver > 16:
        return None
    return (witver, bytes(decoded))


# ── Key & Address helpers ────────────────────────────────────────────────────

def privkey_to_compressed_pubkey(hex_key: str) -> bytes:
    sk = SigningKey.from_string(bytes.fromhex(hex_key), curve=SECP256k1)
    vk = sk.get_verifying_key()
    x, y = vk.pubkey.point.x(), vk.pubkey.point.y()
    prefix = b"\x02" if y % 2 == 0 else b"\x03"
    return prefix + x.to_bytes(32, "big")


def sender_address_to_pkh(address: str, network: str) -> bytes:
    expected_version = 0x6F if network == "testnet" else 0x00
    payload = b58decode_check(address)
    if len(payload) != 21 or payload[0] != expected_version:
        raise ValueError(f"Endereço remetente inválido para {network} (P2PKH): {address}")
    return payload[1:]


def recipient_to_script_pubkey(address: str, network: str) -> bytes:
    addr = address.strip()
    hrp = "tb" if network == "testnet" else "bc"
    if addr.lower().startswith(hrp + "1"):
        decoded = decode_segwit_address(hrp, addr)
        if decoded is None:
            raise ValueError(f"Endereço SegWit inválido para {network}: {address}")
        witver, witprog = decoded
        return segwit_script(witver, witprog)

    try:
        payload = b58decode_check(addr)
    except Exception as e:
        raise ValueError(f"Endereço de destino inválido: {address}") from e

    if len(payload) != 21:
        raise ValueError(f"Tamanho inválido do endereço: {address}")

    version = payload[0]
    body = payload[1:]
    if network == "testnet":
        if version == 0x6F:
            return p2pkh_script(body)
        if version == 0xC4:
            return p2sh_script(body)
    else:
        if version == 0x00:
            return p2pkh_script(body)
        if version == 0x05:
            return p2sh_script(body)

    raise ValueError(f"Endereço de destino não pertence à rede {network}: {address}")


# ── Network helpers ───────────────────────────────────────────────────────────

def esplora_apis(network: str) -> List[str]:
    if network == "testnet":
        return [
            "https://blockstream.info/testnet/api",
            "https://mempool.space/testnet/api",
        ]
    return [
        "https://blockstream.info/api",
        "https://mempool.space/api",
    ]


def fetch_utxos(address: str, network: str) -> list:
    last_err = None
    for base in esplora_apis(network):
        url = f"{base}/address/{address}/utxo"
        try:
            with urllib.request.urlopen(url, timeout=20) as r:
                return json.loads(r.read())
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            last_err = e
    raise RuntimeError(f"UTXO fetch failed on all providers: {last_err}") from last_err


def broadcast_tx(raw_hex: str, network: str) -> str:
    data = raw_hex.encode("utf-8")
    last_err = None
    for base in esplora_apis(network):
        url = f"{base}/tx"
        req = urllib.request.Request(
            url, data=data, method="POST",
            headers={"Content-Type": "text/plain"},
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read().decode("utf-8").strip()
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as e:
            last_err = e
    raise RuntimeError(f"Broadcast failed on all providers: {last_err}") from last_err


# ── Transaction builder ───────────────────────────────────────────────────────

def estimate_p2pkh_tx_vbytes(n_inputs: int, recipient_script_len: int, has_change: bool) -> int:
    # Base overhead: version (4) + in_count (1) + out_count (1) + locktime (4) = 10
    # Each P2PKH input: txid (32) + vout (4) + scriptSig (~107) + varint (1) + seq (4) = 148
    # Recipient output: value (8) + varint (1) + script_len
    # Optional P2PKH change output: 8 + 1 + 25 = 34
    base = 10
    in_bytes = 148 * n_inputs
    out_bytes = (9 + recipient_script_len) + (34 if has_change else 0)
    return base + in_bytes + out_bytes


def select_utxos_and_fee(
    utxos: list,
    amount_sats: int,
    fee_rate: int,
    recipient_script_len: int,
) -> Tuple[list, int, int]:
    """Select UTXOs (largest-first) with dynamic fee calculation matching actual tx size."""
    selected: list = []
    total_in = 0
    sorted_utxos = sorted(utxos, key=lambda x: x["value"], reverse=True)

    for u in sorted_utxos:
        selected.append(u)
        total_in += u["value"]

        fee_with_change = fee_rate * estimate_p2pkh_tx_vbytes(len(selected), recipient_script_len, True)
        if total_in >= amount_sats + fee_with_change + DUST_LIMIT:
            change_sats = total_in - amount_sats - fee_with_change
            return selected, fee_with_change, change_sats

        fee_no_change = fee_rate * estimate_p2pkh_tx_vbytes(len(selected), recipient_script_len, False)
        if total_in >= amount_sats + fee_no_change:
            return selected, total_in - amount_sats, 0

    needed_est = amount_sats + fee_rate * estimate_p2pkh_tx_vbytes(max(len(selected), 1), recipient_script_len, False)
    raise ValueError(
        f"Saldo insuficiente: {total_in} sats disponíveis, ~{needed_est} sats necessários "
        f"({amount_sats} envio + taxa estimada)"
    )


def build_and_sign(
    private_key_hex: str,
    sender_address: str,
    recipient_address: str,
    amount_sats: int,
    fee_rate: int,
    utxos: list,
    network: str = "mainnet",
) -> str:
    """Return raw signed transaction hex."""
    sk = SigningKey.from_string(bytes.fromhex(private_key_hex), curve=SECP256k1)
    compressed_pub = privkey_to_compressed_pubkey(private_key_hex)
    derived_pkh = hash160(compressed_pub)
    sender_pkh = sender_address_to_pkh(sender_address, network)
    if derived_pkh != sender_pkh:
        raise ValueError("Chave privada não corresponde ao endereço remetente")

    recipient_script = recipient_to_script_pubkey(recipient_address, network)
    selected, _fee_sats, change_sats = select_utxos_and_fee(
        utxos, amount_sats, fee_rate, len(recipient_script)
    )

    outputs = [(amount_sats, recipient_script)]
    if change_sats > DUST_LIMIT:
        outputs.append((change_sats, p2pkh_script(sender_pkh)))

    def encode_outputs() -> bytes:
        r = varint(len(outputs))
        for value, script in outputs:
            r += struct.pack("<q", value) + varint(len(script)) + script
        return r

    VERSION = struct.pack("<I", 1)
    LOCKTIME = struct.pack("<I", 0)
    SIGHASH_ALL = struct.pack("<I", 1)
    n_inputs = len(selected)

    script_sigs: List[bytes] = []
    for i, _utxo in enumerate(selected):
        serialised_ins = varint(n_inputs)
        for j, u in enumerate(selected):
            txid_le = bytes.fromhex(u["txid"])[::-1]
            vout = struct.pack("<I", u["vout"])
            seq = b"\xff\xff\xff\xff"
            sub = p2pkh_script(sender_pkh) if j == i else b""
            serialised_ins += txid_le + vout + varint(len(sub)) + sub + seq

        preimage = VERSION + serialised_ins + encode_outputs() + LOCKTIME + SIGHASH_ALL
        sig_der = sk.sign_digest(hash256(preimage), sigencode=sigencode_der_canonize)
        sig_with_hashtype = sig_der + b"\x01"  # SIGHASH_ALL

        script_sig = (
            varint(len(sig_with_hashtype)) + sig_with_hashtype
            + varint(len(compressed_pub)) + compressed_pub
        )
        script_sigs.append(script_sig)

    final_inputs = varint(n_inputs)
    for utxo, ssig in zip(selected, script_sigs):
        txid_le = bytes.fromhex(utxo["txid"])[::-1]
        vout = struct.pack("<I", utxo["vout"])
        seq = b"\xff\xff\xff\xff"
        final_inputs += txid_le + vout + varint(len(ssig)) + ssig + seq

    raw_tx = VERSION + final_inputs + encode_outputs() + LOCKTIME
    return raw_tx.hex()


# ── Entry point ───────────────────────────────────────────────────────────────

def main() -> None:
    try:
        payload = json.loads(sys.stdin.read())
        private_key_hex = payload["privateKey"]
        sender_address = payload["senderAddress"]
        recipient_address = payload["recipient"]
        amount_btc = float(payload["amountBtc"])
        fee_rate = int(payload.get("feeRateSatVbyte", 10))
        network = str(payload.get("network", "mainnet")).strip().lower()
        if network not in ("mainnet", "testnet"):
            raise ValueError(f"Rede inválida: {network}")
        dry_run = bool(payload.get("dryRun", False))
        override_utxos = payload.get("utxos")
    except (KeyError, ValueError, json.JSONDecodeError) as e:
        print(json.dumps({"error": f"Input inválido: {e}"}))
        sys.exit(1)

    try:
        amount_sats = int(round(amount_btc * 1e8))
        if amount_sats < DUST_LIMIT:
            raise ValueError(f"O valor mínimo de envio é {DUST_LIMIT} sats (limite de poeira)")
        if fee_rate <= 0 or fee_rate > MAX_FEE_RATE:
            raise ValueError(f"A taxa deve estar entre 1 e {MAX_FEE_RATE} sat/vB")

        utxos = override_utxos if override_utxos is not None else fetch_utxos(sender_address, network)
        if not utxos:
            raise ValueError("Nenhum UTXO encontrado. A carteira está vazia ou aguardando confirmações.")

        raw_hex = build_and_sign(
            private_key_hex, sender_address, recipient_address,
            amount_sats, fee_rate, utxos, network=network,
        )

        if dry_run:
            txid = hash256(bytes.fromhex(raw_hex))[::-1].hex()
            print(json.dumps({"txHash": txid, "rawHex": raw_hex}))
        else:
            tx_hash = broadcast_tx(raw_hex, network)
            print(json.dumps({"txHash": tx_hash}))

    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
