"""Offline image -> textured mesh approximation. No camera access or remote inference."""
import os
import sys
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
root = Path(__file__).resolve().parents[1] / ".local" / "sculpt"
sys.path.insert(0, str(root / "cpu"))
import numpy as np
import onnxruntime as ort
from PIL import Image
from skimage.measure import marching_cubes
from scipy.ndimage import maximum_filter, gaussian_filter, map_coordinates
from scipy.optimize import minimize
import torch
import trimesh
from omegaconf import OmegaConf
from tsr.system import TSR
from tsr.models.tokenizers import image as tokenizer

torch.set_num_threads(min(os.cpu_count() or 2, 4))
tokenizer.hf_hub_download = lambda **kw: str(root / "dino.json")


def foreground(path):
    im = Image.open(path).convert("RGBA")
    if im.width * im.height > 2000000:
        raise ValueError("Resize before reconstruction")
    if im.getchannel("A").getextrema()[0] > 128:
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 2
        net = ort.InferenceSession(str(root / "mask.onnx"), opts, providers=["CPUExecutionProvider"])
        rgb = np.asarray(im.convert("RGB").resize((320, 320)), dtype=np.float32)
        rgb = (rgb / max(rgb.max(), 1) - [.485, .456, .406]) / [.229, .224, .225]
        mask = net.run(None, {net.get_inputs()[0].name: rgb.transpose(2, 0, 1)[None].astype("float32")})[0][0, 0]
        if np.ptp(mask) < .1:
            raise ValueError("Unable to isolate subject")
        mask = (mask - mask.min()) / np.ptp(mask)
        alpha = np.clip((mask - .23) * 2.4, 0, 1)
        im.putalpha(Image.fromarray((alpha * 255).astype("uint8")).resize(im.size))
    bounds = im.getchannel("A").point(lambda x: 255 if x > 120 else 0).getbbox()
    if not bounds:
        raise ValueError("No foreground")
    subject = im.crop(bounds)
    size = int(max(subject.size) / .85)
    square = Image.new("RGB", (size, size), (127, 127, 127))
    square.paste(subject, ((size - subject.width)//2, (size - subject.height)//2), subject)
    return square


def load():
    cfg = OmegaConf.load(root / "pinned.yaml")
    OmegaConf.resolve(cfg)
    model = TSR(cfg)
    model.load_state_dict(torch.load(root / "model.ckpt", map_location="cpu", weights_only=True, mmap=True))
    model.renderer.set_chunk_size(32768)
    return model.eval()


def texture_front(mesh, photo):
    # Register the input to the learned colours. Only project onto camera-facing
    # visible triangles. Hidden surfaces retain the network's vertex colours.
    xyz = mesh.vertices.copy()
    xyz /= np.max(mesh.extents)
    xyz -= (xyz.min(0) + xyz.max(0)) / 2
    rgb = mesh.visual.vertex_colors[:,:3].astype(float) / 255
    def projection(params):
        scale, shift_x, shift_y, perspective = params
        return xyz[:,:2] * scale / (1 - xyz[:,2:3] * perspective) + [shift_x, shift_y]
    def front(uv):
        x,y = np.clip(np.round(uv.T * 128).astype(int),0,127)
        depth = np.full((128,128), -10.)
        np.maximum.at(depth,(x,y),xyz[:,2])
        return (maximum_filter(depth,3)[x,y] - xyz[:,2] < .05) & (mesh.vertex_normals[:,2] > .02)
    params=[.84,.5,.5,.4]
    pic=gaussian_filter(np.array(photo.resize((180,180)), dtype=float)/255, (1.6,1.6,0))
    for _ in range(2):
        mask=front(projection(params))
        if not mask.any():
            return mesh
        def score(p):
            u,v=projection(p)[mask].T
            return sum(np.mean(np.abs(map_coordinates(pic[:,:,k], [(1-v)*179,u*179],order=1,mode="nearest")-rgb[mask,k])) for k in range(3))
        params=minimize(score,params,method="Powell",bounds=[(.68,.97),(.41,.59),(.41,.59),(.0,.72)],options={"maxiter":5}).x
    uv=projection(params)
    selected=front(uv)[mesh.faces].sum(axis=1)>=2
    if not selected.any() or selected.all():
        return mesh
    parts=[]
    for photo_side in (True,False):
        faces=mesh.faces[selected==photo_side]
        ids,indices=np.unique(faces.flatten(),return_inverse=True)
        part=trimesh.Trimesh(mesh.vertices[ids],indices.reshape(-1,3),vertex_normals=mesh.vertex_normals[ids],process=False)
        if photo_side:
            material=trimesh.visual.material.PBRMaterial(baseColorTexture=photo,metallicFactor=0,roughnessFactor=1)
            part.visual=trimesh.visual.TextureVisuals(uv=np.clip(uv[ids],.002,.998),material=material)
        else:
            part.visual.vertex_colors=mesh.visual.vertex_colors[ids]
        parts.append(part)
    return trimesh.Scene(parts)


@torch.inference_mode()
def generate(net, source, output):
    photo = foreground(source)
    code = net([photo], device="cpu")[0]
    radius = net.renderer.cfg.radius
    size = 144
    axis = torch.linspace(-radius, radius, size)
    # Sample in slabs to bound peak memory on small machines.
    def density(x):
        pts = torch.stack(torch.meshgrid(x,axis,axis,indexing="ij"), -1).reshape(-1,3)
        return net.renderer.query_triplane(net.decoder,pts,code)["density_act"].flatten()
    field = torch.cat([density(x) for x in axis.split(4)]).view(size,size,size)
    vertices,faces,_,_ = marching_cubes(field.numpy(), level=25, allow_degenerate=False)
    xyz = vertices.copy() * (2 * radius / (size - 1)) - radius
    colors = net.renderer.query_triplane(net.decoder, torch.from_numpy(xyz).float(), code)["color"].numpy()
    # Z-up to Y-up. Preserve the projected colour under neutral studio lighting.
    mesh = trimesh.Trimesh(vertices=xyz[:,[1,2,0]], faces=faces.copy(), process=False)
    if mesh.volume < 0:
        mesh.invert()
    mesh.visual.vertex_colors = (255 * colors.clip(0,1)).astype("uint8")
    mesh.apply_translation(-mesh.bounds.mean(axis=0))
    mesh.apply_scale(.30 / max(mesh.extents))
    mesh.apply_translation([0,-mesh.bounds[0,1],0])
    if len(faces)<200 or not np.isfinite(mesh.vertices).all():
        raise ValueError("Insufficient geometry")
    glb = trimesh.exchange.gltf.export_glb(texture_front(mesh,photo), include_normals=True)
    if len(glb)>8000000:
        raise ValueError("Mesh too large")
    Path(output).write_bytes(glb)
    print(Path(output).name, len(faces), "faces",len(glb),"bytes",flush=True)


if __name__=="__main__":
    if len(sys.argv)<3 or len(sys.argv)%2==0:
        sys.exit("Pass pairs of source image and output path")
    network=load()
    for src,dest in zip(sys.argv[1::2],sys.argv[2::2]):
        generate(network,src,dest)
