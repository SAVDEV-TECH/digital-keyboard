from __future__ import annotations

import datetime
import ipaddress
import json
import os
import socket
import sys
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class LocalTlsCert:
    cert_path: Path
    key_path: Path
    fingerprint: str
    lan_ip: str


def default_cert_dir() -> Path:
    """Return the per-user directory for cached local TLS certificates."""
    if sys.platform == "win32":
        appdata = os.environ.get("APPDATA")
        if appdata:
            return Path(appdata) / "DigitalKeyboard" / "certs"
        return Path.home() / ".digital-keyboard" / "certs"

    xdg = os.environ.get("XDG_CONFIG_HOME")
    if xdg:
        return Path(xdg) / "digital-keyboard" / "certs"
    return Path.home() / ".config" / "digital-keyboard" / "certs"


def _format_fingerprint(raw_sha256: bytes) -> str:
    hex_str = raw_sha256.hex().upper()
    # Short 8-byte (16 hex char) readable fingerprint for quick visual verification
    pairs = [hex_str[i : i + 2] for i in range(0, 16, 2)]
    return ":".join(pairs)


def ensure_local_tls_cert(
    lan_ip: str,
    *,
    cert_dir: Path | None = None,
    hostname: str | None = None,
) -> LocalTlsCert:
    """Load or generate a local self-signed ECDSA P-256 TLS certificate for lan_ip.

    Regenerates automatically if the laptop's LAN IP changed or the certificate
    has fewer than 30 days remaining before expiration.
    """
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

    target_dir = cert_dir or default_cert_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    cert_path = target_dir / "local-cert.pem"
    key_path = target_dir / "local-key.pem"
    meta_path = target_dir / "local-meta.json"
    host = hostname or socket.gethostname() or "localhost"

    now = datetime.datetime.now(datetime.timezone.utc)

    # Reuse existing cert if valid for this LAN IP and not expiring soon
    if cert_path.is_file() and key_path.is_file() and meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            if meta.get("lan_ip") == lan_ip and meta.get("hostname") == host:
                existing = x509.load_pem_x509_certificate(cert_path.read_bytes())
                not_after = existing.not_valid_after_utc
                if not_after > now + datetime.timedelta(days=30):
                    fp = _format_fingerprint(existing.fingerprint(hashes.SHA256()))
                    return LocalTlsCert(
                        cert_path=cert_path,
                        key_path=key_path,
                        fingerprint=fp,
                        lan_ip=lan_ip,
                    )
        except Exception:
            pass

    private_key = ec.generate_private_key(ec.SECP256R1())

    subject = issuer = x509.Name(
        [
            x509.NameAttribute(NameOID.COMMON_NAME, "Digital Keyboard Local Agent"),
            x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Digital Keyboard"),
        ]
    )

    san_entries: list[x509.GeneralName] = [
        x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
    ]
    if host and host.lower() != "localhost":
        try:
            san_entries.append(x509.DNSName(host))
        except ValueError:
            pass

    try:
        parsed_ip = ipaddress.ip_address(lan_ip)
        if str(parsed_ip) != "127.0.0.1":
            san_entries.append(x509.IPAddress(parsed_ip))
    except ValueError:
        pass

    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - datetime.timedelta(minutes=5))
        .not_valid_after(now + datetime.timedelta(days=365))
        .add_extension(x509.SubjectAlternativeName(san_entries), critical=False)
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                key_encipherment=True,
                content_commitment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(
            x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]),
            critical=False,
        )
        .sign(private_key, hashes.SHA256())
    )

    cert_bytes = cert.public_bytes(serialization.Encoding.PEM)
    key_bytes = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )

    cert_path.write_bytes(cert_bytes)
    key_path.write_bytes(key_bytes)
    if sys.platform != "win32":
        try:
            os.chmod(key_path, 0o600)
        except OSError:
            pass

    fp = _format_fingerprint(cert.fingerprint(hashes.SHA256()))
    meta_path.write_text(
        json.dumps(
            {
                "lan_ip": lan_ip,
                "hostname": host,
                "fingerprint": fp,
                "generated_at": now.isoformat(timespec="seconds"),
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return LocalTlsCert(
        cert_path=cert_path,
        key_path=key_path,
        fingerprint=fp,
        lan_ip=lan_ip,
    )
