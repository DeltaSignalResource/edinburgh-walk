// Per-object, error-bounded simplification: error is a fraction of each mesh's own radius,
// so a bicycle keeps its spokes while a 20 m facade loses only flat-area vertices.
// Thin decals (road paint, lettering) are left untouched: they are separate slivers
// that any error budget would erase.
// usage: node simplify_hd.mjs in.glb out.glb <error>
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
const [, , input, output, err] = process.argv;
const ABS = Number(process.env.ABS || 0.03);
const KEEP = /Roadpaint|Doubleyellow|Linestone|lettering|Lettering|Signwhite/;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const tris = (p) => (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
await doc.transform(weld());
let before = 0, after = 0, kept = 0;
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    before += tris(prim);
    const name = prim.getMaterial() ? prim.getMaterial().getName() : '';
    if (KEEP.test(name)) { kept++; after += tris(prim); continue; }
    // weld() can share accessors between primitives; give this one its own before editing
    const owners = (a) => a.listParents().filter((x) => x.propertyType === 'Primitive').length;
    for (const sem of prim.listSemantics()) { const a = prim.getAttribute(sem); if (owners(a) > 1) prim.setAttribute(sem, a.clone()); }
    if (prim.getIndices() && owners(prim.getIndices()) > 1) prim.setIndices(prim.getIndices().clone());
    // relative budget, capped to an absolute ABS metres so roads and long terraces stay put
    const pos = prim.getAttribute('POSITION'); const lo = pos.getMin([]), hi = pos.getMax([]);
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-3);
    const e = Math.min(Number(err), ABS / ext);
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0, error: e, lockBorder: false });
    const left = prim.getIndices() ? prim.getIndices().getCount() : 0;
    if (left < 3) { prim.dispose(); continue; }  // collapsed sliver: drop it (empty accessors break loaders)
    after += tris(prim);
  }
}
await doc.transform(prune());
console.log(input, 'unique tris', before, '->', after, '; decal primitives kept', kept);
await io.write(output, doc);
