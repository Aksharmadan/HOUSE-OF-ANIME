#!/bin/sh
set -eu
umask 077
mkdir -p .local/sculpt
cd .local/sculpt
rm -f ready
if [ ! -d env ]; then python3 -m venv env; fi
env/bin/pip install torch==2.16.0 transformers==4.48.3 huggingface-hub==0.36.2 omegaconf==2.4.0 einops==0.8.2 trimesh==5.2.6 onnxruntime==1.32.0 scikit-image==0.26.0 imageio-ffmpeg
commit=107cefdc244c39106fa830359024f6a2f1c78871
if [ ! -d code ]; then
 git init -q code
 git -C code fetch --depth=1 https://github.com/VAST-AI-Research/TripoSR.git "$commit"
 git -C code checkout --detach "$commit"
fi
test "$(git -C code rev-parse HEAD)" = "$commit"
fetch_weight(){
 if [ ! -f "$1" ]; then
   curl --retry 3 -fLsS "$2" -o "$1.download"
   mv "$1.download" "$1"
 fi
 printf '%s  %s\n' "$3" "$1" | shasum -a 256 -c -
}
base=https://huggingface.co/stabilityai/TripoSR/resolve/5b521936b01fbe1890f6f9baed0254ab6351c04a
fetch_weight model.ckpt "$base/model.ckpt" 429e2c6b22a0923967459de24d67f05962b235f79cde6b032aa7ed2ffcd970ee
fetch_weight pinned.yaml "$base/config.yaml" 74ca708ce086bf68e97709ea6b3d91f14717921c04691e84043f0eb8fcc68e62
fetch_weight dino.json https://huggingface.co/facebook/dino-vitb16/resolve/main/config.json b87c0270b97db085fd82cf114a761fd0f62ae7914fbd407c752a2260646b689c
fetch_weight mask.onnx https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx 309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8
# Only use TripoSR's network. Local preprocessing and CPU surface extraction are in sculpt.py.
mkdir -p cpu
git -C code archive "$commit" tsr LICENSE | tar -x -C cpu
sed '/^import rembg$/d' code/tsr/utils.py > cpu/tsr/utils.py
sed '/^from torchmcubes import/d' code/tsr/models/isosurface.py > cpu/tsr/models/isosurface.py
touch ready
