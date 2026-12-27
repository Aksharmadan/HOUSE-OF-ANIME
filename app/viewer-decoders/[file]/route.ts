import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
const files = {
  'draco_decoder.js': 'draco/gltf/draco_decoder.js',
  'draco_decoder.wasm': 'draco/gltf/draco_decoder.wasm',
  'draco_wasm_wrapper.js': 'draco/gltf/draco_wasm_wrapper.js',
  'basis_transcoder.js': 'basis/basis_transcoder.js',
  'basis_transcoder.wasm': 'basis/basis_transcoder.wasm',
  'meshopt_decoder.module.js': 'meshopt_decoder.module.js',
} as const
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  if (!Object.hasOwn(files, file)) return new Response(null, { status: 404 })
  const bytes = await readFile(
    join(process.cwd(), 'node_modules/three/examples/jsm/libs', files[file as keyof typeof files]),
  )
  // model-viewer uses a classic script tag to initialize its bundled Meshopt decoder.
  const body =
    file === 'meshopt_decoder.module.js'
      ? '(()=>{' + bytes.toString().replace(/export\s*\{\s*MeshoptDecoder\s*\};?\s*$/, '') + '})();'
      : new Uint8Array(bytes)
  return new Response(body, {
    headers: {
      'Content-Type': file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript',
      'Cache-Control': 'public, max-age=86400',
    },
  })
}
