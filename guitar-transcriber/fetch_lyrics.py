"""Optional, pinned Chinese lyrics model. No audio is opened by the installer."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen


MODEL = Path(__file__).resolve().parent / ".models" / "lyrics-small"
SOURCE = ("https://huggingface.co/Systran/faster-whisper-small/resolve/"
          "536b0662742c02347bc0e980a01041f333bce120/")
FILES = {
    "config.json": "b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828",
    "tokenizer.json": "fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab",
    "vocabulary.txt": "34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913",
    "model.bin": "3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671",
}


def matches(path, expected):
    digest = sha256()
    with path.open("rb") as stream:
        while block := stream.read(1024*1024):
            digest.update(block)
    return digest.hexdigest() == expected


def install():
    MODEL.mkdir(parents=True, exist_ok=True)
    for name, expected in FILES.items():
        dest = MODEL / name
        if dest.is_file() and matches(dest, expected):
            continue
        tmp = None
        print("Downloading", name, flush=True)
        try:
            with urlopen(SOURCE + name, timeout=120) as src, NamedTemporaryFile(
                    dir=MODEL, delete=False) as out:
                tmp = Path(out.name)
                limit = 500_000_000 if name == "model.bin" else 4_000_000
                while block := src.read(1024*1024):
                    if out.tell()+len(block) > limit:
                        raise ValueError("Unexpected file size for " + name)
                    out.write(block)
            if not matches(tmp, expected):
                raise ValueError("Model checksum mismatch for " + name)
            tmp.replace(dest)
        finally:
            if tmp:
                tmp.unlink(missing_ok=True)
    print("Local lyrics model ready.")


if __name__ == "__main__":
    install()
