"""Optional model setup. Never send a recording to a model provider."""
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen

TARGET = Path(__file__).resolve().parent / ".models" / "UVR_MDXNET_Main.onnx"
URL = ("https://github.com/TRvlvr/model_repo/releases/download/"
       "all_public_uvr_models/UVR_MDXNET_Main.onnx")
DIGEST = "8289784cda38543ff431add4070662813311a8cccfc0112ca82f76d9dba2b4ca"


def install():
    if TARGET.exists():
        return
    TARGET.parent.mkdir(parents=True,exist_ok=True)
    temp = None
    try:
        digest = sha256()
        with urlopen(URL,timeout=60) as response, NamedTemporaryFile(
                dir=TARGET.parent, delete=False) as out:
            temp = Path(out.name)
            while block := response.read(1024*1024):
                out.write(block)
                digest.update(block)
                if out.tell()>70_000_000:
                    raise ValueError("Unexpected model size")
        if digest.hexdigest()!=DIGEST:
            raise ValueError("Vocal model checksum mismatch")
        if not TARGET.exists():
            temp.replace(TARGET)
    finally:
        if temp:
            temp.unlink(missing_ok=True)


if __name__ == "__main__":
    install()
