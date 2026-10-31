import sys
import os
import io
import onnxruntime as ort
import numpy as np
from PIL import Image

MODEL_PATH = "/tmp/silueta.onnx"

session = ort.InferenceSession(MODEL_PATH, providers=["CPUExecutionProvider"])
input_name = session.get_inputs()[0].name

def remove_background(image_bytes: bytes) -> bytes:
    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    orig_w, orig_h = img.size

    resized = img.resize((320, 320), Image.Resampling.BILINEAR)
    arr = np.array(resized).astype(np.float32) / 255.0

    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    arr = (arr - mean) / std
    arr = np.transpose(arr, (2, 0, 1))
    arr = np.expand_dims(arr, 0)

    outputs = session.run(None, {input_name: arr})
    mask = outputs[0][0, 0]
    mask = (mask - mask.min()) / (mask.max() - mask.min() + 1e-8)
    
    # Crisp threshold cutoff for clean cutout without street artifacts
    mask = np.where(mask < 0.20, 0.0, mask)
    
    mask_img = Image.fromarray((mask * 255).astype(np.uint8), mode="L")
    mask_img = mask_img.resize((orig_w, orig_h), Image.Resampling.BILINEAR)

    rgba = img.convert("RGBA")
    rgba.putalpha(mask_img)

    out_io = io.BytesIO()
    rgba.save(out_io, format="PNG", optimize=True)
    return out_io.getvalue()

def process_batch_dir(in_dir: str, out_dir: str):
    os.makedirs(out_dir, exist_ok=True)
    files = [f for f in os.listdir(in_dir) if f.endswith(".jpg")]
    total = len(files)
    for idx, fname in enumerate(files):
        in_path = os.path.join(in_dir, fname)
        out_name = os.path.splitext(fname)[0] + ".png"
        out_path = os.path.join(out_dir, out_name)
        try:
            with open(in_path, "rb") as f:
                in_bytes = f.read()
            out_bytes = remove_background(in_bytes)
            with open(out_path, "wb") as f:
                f.write(out_bytes)
            print(f"[{idx+1}/{total}] Processed {fname} -> {out_name}", flush=True)
        except Exception as e:
            print(f"[{idx+1}/{total}] Error {fname}: {e}", flush=True)

if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "--batch-dir":
        process_batch_dir(sys.argv[2], sys.argv[3])
    elif len(sys.argv) >= 3:
        in_file = sys.argv[1]
        out_file = sys.argv[2]
        with open(in_file, "rb") as f:
            in_bytes = f.read()
        out_bytes = remove_background(in_bytes)
        with open(out_file, "wb") as f:
            f.write(out_bytes)
        print("DONE")
    else:
        print("Usage: python3 process_nobg.py --batch-dir <in_dir> <out_dir>")
        sys.exit(1)

