"""Assemble the Edinburgh Old Town scene with bpy and export web-ready GLB chunks.

Usage: python game_build.py <repo_root> <out_dir>
Runs the original src/blend.py assembly (without saving/rendering), swaps the
Cycles node materials for flat PBR approximations, bakes per-face stone tone
and patina into vertex colours, freezes walkers/traffic in their first pose
and writes one GLB per top-level district collection, plus lights.json.
"""
import sys, json, math, time
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ROOT / 'src'))

import bpy
import numpy as np

PARTS = """street flights closes civic bronze cross west devil mile bridge kirk station
cockburn traffic paving service rainbed streetlife walkers terrace garden ward ends
uppermile princes highcast parliament eastsky""".split()

# --- Materials: Poly Haven scans are not available here. Keep the graph logic,
# feed a neutral grey wherever a scanned texture would have been sampled.
import finishes
_tex = finishes.Graph.tex
TEXUSE = {}
def tex(self, key, slot='Diffuse', size=1., vec=None, box=True, label='', data=None):
    TEXUSE.setdefault(self.m.name, []).append((str(key), slot, size if not isinstance(size, tuple) else list(size), bool(box)))
    try:
        return _tex(self, key, slot, size, vec, box, label, data)
    except (StopIteration, RuntimeError, FileNotFoundError, OSError):
        n = self.n('RGB', 'missing ' + str(key))
        n.outputs[0].default_value = (.5, .5, .5, 1) if slot == 'Diffuse' else (.5, .5, 1, 1)
        return n.outputs[0]
finishes.Graph.tex = tex
_make = finishes.make
FAILED = []
def make(key):
    try:
        return _make(key)
    except Exception as e:  # fall back to a plain material carrying the key
        FAILED.append((key, repr(e)[:120]))
        m = bpy.data.materials.new('Fallback / ' + key)
        m.diffuse_color = (.3, .26, .22, 1)
        return m
finishes.make = make
import lens
lens.atmosphere = lambda sc: None  # HDRI sky is a Poly Haven asset; the web build has its own sky

# --- Run the original assembler, minus viewport setup, saving and rendering.
src = (ROOT / 'src' / 'blend.py').read_text('utf8')
cut = src.index('setup_view()\nif args.save')
src = src[:cut]
sys.argv = ['blend.py', '--', '--preset', 'look', '--parts', ','.join(PARTS),
            '--views', 'none', '--cameras', '', '--extra', '']
ns = {'__file__': str(ROOT / 'src' / 'blend.py'), '__name__': '__blend__'}
t0 = time.time()
exec(compile(src, str(ROOT / 'src' / 'blend.py'), 'exec'), ns)
print('ASSEMBLY DONE', round(time.time() - t0, 1), 's; material fallbacks:', len(FAILED), flush=True)
for k, e in FAILED[:30]:
    print('  fallback', k, e)

sc = bpy.context.scene
sc.frame_set(1)
bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()

# --- Bake every object's evaluated world transform and cut it loose from parents,
# constraints and animation. Vehicles hang off animated 'Axle' empties: deleting the
# empties later would otherwise drop the car bodies back to their parent-space origin.
world = {ob.name: ob.matrix_world.copy() for ob in sc.objects}
for ob in sc.objects:
    ob.parent = None
for ob in sc.objects:
    ob.animation_data_clear()
    ob.constraints.clear()
    ob.matrix_world = world[ob.name]
bpy.context.view_layer.update()
depsgraph = bpy.context.evaluated_depsgraph_get()
print('BAKED transforms', len(world), flush=True)

# --- Lights -> JSON (positions in glTF space: x, z, -y)
lights = []
for ob in list(sc.objects):
    if ob.type == 'LIGHT':
        p = ob.matrix_world.translation
        L = ob.data
        lights.append({'p': [round(p.x, 3), round(p.z, 3), round(-p.y, 3)],
                       'c': [round(c, 3) for c in L.color], 'w': round(L.energy, 2),
                       'name': ob.name})
(OUT / 'lights.json').write_text(json.dumps(lights))
print('LIGHTS', len(lights), flush=True)

# --- Freeze deformed / curve objects into plain meshes.
def freeze(ob):
    ev = ob.evaluated_get(depsgraph)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=depsgraph)
    new = bpy.data.objects.new(ob.name, me)
    new.matrix_world = ob.matrix_world.copy()
    for c in ob.users_collection:
        c.objects.link(new)
    for k in ('Quarry', 'Patina'):
        pass
    return new

frozen = 0
for ob in list(sc.objects):
    if ob.type == 'FONT' or (ob.type == 'MESH' and any(m.type == 'ARMATURE' for m in ob.modifiers)):
        freeze(ob)
        bpy.data.objects.remove(ob, do_unlink=True)
        frozen += 1
for ob in list(sc.objects):
    if ob.type in ('LIGHT', 'CAMERA', 'ARMATURE', 'EMPTY', 'CURVE'):
        bpy.data.objects.remove(ob, do_unlink=True)
print('FROZEN', frozen, 'remaining objects', len(sc.objects), flush=True)


# --- Material approximation.
def lin2srgb(c):
    return c * 12.92 if c <= .0031308 else 1.055 * c ** (1 / 2.4) - .055

def describe(m):
    """Flat PBR summary of a (possibly procedural) Cycles material."""
    base = list(m.diffuse_color[:3]); rough = m.roughness; metal = m.metallic
    emit = [0, 0, 0]; estr = 0.; alpha = 1.; trans = 0.
    nt = m.node_tree if m.use_nodes else None
    if nt:
        p = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if p:
            bc = p.inputs['Base Color']
            if not bc.is_linked:
                base = list(bc.default_value[:3])
            for key in ('Roughness', 'Metallic'):
                s = p.inputs[key]
                if not s.is_linked:
                    if key == 'Roughness': rough = s.default_value
                    else: metal = s.default_value
            ec = p.inputs['Emission Color']; es = p.inputs['Emission Strength']
            ecol = list(ec.default_value[:3]) if not ec.is_linked else base
            if es.is_linked:
                # GLOW materials multiply a constant energy by stone variance
                src_node = es.links[0].from_node
                vals = [i.default_value for i in src_node.inputs if not i.is_linked and isinstance(i.default_value, float)]
                es_v = max(vals) if vals else 1.
            else:
                es_v = es.default_value
            if es_v > 0 and max(ecol) > 0:
                emit = ecol; estr = es_v
            tw = p.inputs.get('Transmission Weight')
            if tw is not None:
                trans = tw.default_value if not tw.is_linked else .5
            a = p.inputs['Alpha']
            if not a.is_linked: alpha = a.default_value
    name = m.name.lower()
    glassy = trans > .3 or 'glass' in name or 'glazing' in name
    return dict(base=base, rough=float(rough), metal=float(metal), emit=emit, estr=float(estr),
                glass=bool(glassy), alpha=float(alpha))

web = {}
summary = {}
for m in list(bpy.data.materials):
    if m.users == 0:
        continue
    d = describe(m)
    w = bpy.data.materials.new('W ' + m.name[:50])
    w.use_nodes = True
    p = w.node_tree.nodes.get('Principled BSDF')
    base = d['base']
    rough = min(max(d['rough'], .04), 1.)
    if d['glass']:
        base = [min(c, .06) for c in base] if max(base) > .2 else base
        rough = min(rough, .08);
    p.inputs['Base Color'].default_value = (*base, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = d['metal']
    if d['estr'] > 0:
        # Map Cycles watts-ish emission to a display intensity
        p.inputs['Emission Color'].default_value = (*d['emit'], 1)
        p.inputs['Emission Strength'].default_value = min(4., max(.6, d['estr'] ** .5))
    if d['alpha'] < .99:
        p.inputs['Alpha'].default_value = d['alpha']
        try: w.surface_render_method = 'BLENDED'
        except Exception: pass
    use = [u for u in TEXUSE.get(m.name, []) if u[1] == 'Diffuse']
    if use and not d['glass'] and d['estr'] == 0:
        key, slot, size, box = use[0]
        size = size if not isinstance(size, list) else sum(size[:2]) / 2
        w['tex'] = key
        w['texScale'] = float(size)
        d['tex'] = key; d['texScale'] = float(size)
    web[m.name] = w
    summary[m.name] = d
(OUT / 'materials-summary.json').write_text(json.dumps(summary, indent=0))

for me in bpy.data.meshes:
    for i, m in enumerate(me.materials):
        if m is not None and m.name in web:
            me.materials[i] = web[m.name]

# --- Per-face tone/patina -> corner colour (vertex colour COLOR_0)
coloured = 0
for me in bpy.data.meshes:
    if me.users == 0 or len(me.polygons) == 0:
        continue
    n = len(me.polygons)
    q = np.full(n, .55, 'f'); a = np.zeros(n, 'f')
    if 'Quarry' in me.attributes and me.attributes['Quarry'].domain == 'FACE':
        me.attributes['Quarry'].data.foreach_get('value', q)
    if 'Patina' in me.attributes and me.attributes['Patina'].domain == 'FACE':
        me.attributes['Patina'].data.foreach_get('value', a)
    shade = (.80 + .32 * np.clip(q, 0, 1)) * (1 - .38 * np.clip(a, 0, 1))
    shade = np.clip(shade, .35, 1.1)
    loops = np.empty(n, 'i'); me.polygons.foreach_get('loop_total', loops)
    per_loop = np.repeat(shade, loops)
    col = np.stack([per_loop, per_loop * .99, per_loop * .975, np.ones_like(per_loop)], 1).astype('f')
    for name in [c.name for c in me.color_attributes]:
        me.color_attributes.remove(me.color_attributes[name])
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    ca.data.foreach_set('color', col.ravel())
    me.color_attributes.active_color = ca
    for k in ('Quarry', 'Patina'):
        if k in me.attributes:
            me.attributes.remove(me.attributes[k])
    for uv in list(me.uv_layers):
        me.uv_layers.remove(uv)
    coloured += 1
print('COLOURED meshes', coloured, flush=True)

# --- Drop custom properties so only material extras reach the GLB
for ob in sc.objects:
    for k in list(ob.keys()):
        del ob[k]
for me in bpy.data.meshes:
    for k in list(me.keys()):
        del me[k]
(OUT / 'texuse.json').write_text(json.dumps(TEXUSE))

# --- Inventory by top-level collection
def top(c):
    return c
tops = list(sc.collection.children)
inventory = {}
for c in tops:
    obs = [o for o in c.all_objects if o.type == 'MESH']
    tris = 0
    for o in obs:
        me = o.data
        lt = np.empty(len(me.polygons), 'i'); me.polygons.foreach_get('loop_total', lt)
        tris += int((lt - 2).sum())
    inventory[c.name] = {'objects': len(obs), 'tris': tris}
    print('COLLECTION', c.name, len(obs), 'objects', tris, 'tris', flush=True)
(OUT / 'inventory.json').write_text(json.dumps(inventory, indent=1))

# --- Export one GLB per top-level collection
for c in tops:
    obs = [o for o in c.all_objects if o.type == 'MESH']
    if not obs:
        continue
    for o in sc.objects: o.select_set(False)
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    safe = ''.join(ch if ch.isalnum() else '_' for ch in c.name)[:40].strip('_')
    path = OUT / f'raw_{safe}.glb'
    t = time.time()
    bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True,
                              export_apply=True, export_texcoords=False, export_normals=True,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_cameras=False, export_lights=False, export_extras=True,
                              export_yup=True, export_animations=False, export_skins=False,
                              export_morph=False)
    print('EXPORTED', path.name, round(path.stat().st_size / 1e6, 1), 'MB', round(time.time() - t, 1), 's', flush=True)
# --- Collision set: everything solid, one plain material, trees' fine twigs and people left out
plain = bpy.data.materials.new('collide')
skip_mats = {'garden_twig', 'garden_lastleaf', 'garden_cut'}
removed = 0
for ob in list(sc.objects):
    if ob.type != 'MESH':
        continue
    names = {(m.name if m else '') for m in ob.data.materials}
    low = ' '.join(names).lower() + ' ' + ob.name.lower()
    if ('walker' in low) or any(k in low for k in skip_mats) or ob.dimensions.length < .25:
        bpy.data.objects.remove(ob, do_unlink=True); removed += 1
for me in bpy.data.meshes:
    for i in range(len(me.materials)):
        me.materials[i] = plain
    for ca in list(me.color_attributes):
        me.color_attributes.remove(ca)
for o in sc.objects: o.select_set(o.type == 'MESH')
bpy.ops.export_scene.gltf(filepath=str(OUT / 'raw_collision.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_texcoords=False, export_normals=False,
                          export_vertex_color='NONE', export_materials='NONE', export_cameras=False,
                          export_lights=False, export_extras=False, export_yup=True, export_animations=False)
print('COLLISION removed', removed, round((OUT / 'raw_collision.glb').stat().st_size / 1e6, 1), 'MB', flush=True)
print('ALL DONE', round(time.time() - t0, 1), flush=True)
