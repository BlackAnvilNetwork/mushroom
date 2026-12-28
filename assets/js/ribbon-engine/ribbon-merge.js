/**
 * Arena static-mesh optimizer for ribbon character rigs.
 *
 * Merges static sibling-subtree meshes that share one material into a single
 * BufferGeometry per (rigid frame, material) so a crowd of fighters costs a
 * fraction of the draw calls, with identical pixels.
 *
 * Rules (conservative, zero visual change):
 *  - Never merges across independently animated frames: skeleton joints, the
 *    root, any group tagged `userData.animatedTag` (capePivot, haloPivot, ...),
 *    and the cap anchor (toggled as a unit by setBaseCapVisible).
 *  - Never touches facial expression meshes (anything under the expression
 *    root, the eyes, or tagged `expressionPart`).
 *  - Never merges meshes that are effectively hidden, that use material
 *    arrays, morph targets, skinning, or non position/normal/uv attributes.
 *  - Static descendants are baked with their transform relative to the rigid
 *    frame, so nested equipment groups keep their exact placement.
 */

const MERGEABLE_ATTRS = new Set(["position", "normal", "uv"]);

function isEffectivelyVisible(obj, stopAt) {
  let o = obj;
  while (o) {
    if (o.visible === false) return false;
    if (o === stopAt) break;
    o = o.parent;
  }
  return true;
}

function geometryMergeable(mesh) {
  const g = mesh.geometry;
  if (!g || !g.attributes || !g.attributes.position) return false;
  if (Array.isArray(mesh.material) || !mesh.material) return false;
  if (mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.isBatchedMesh) return false;
  if (g.morphAttributes && Object.keys(g.morphAttributes).length) return false;
  if (mesh.morphTargetInfluences) return false;
  for (const [name, attr] of Object.entries(g.attributes)) {
    if (!MERGEABLE_ATTRS.has(name)) return false;
    if (attr.isInterleavedBufferAttribute) return false;
  }
  if (!g.attributes.normal) return false;
  if (g.drawRange && (g.drawRange.start !== 0 || (g.drawRange.count !== Infinity && g.drawRange.count < (g.index ? g.index.count : g.attributes.position.count)))) return false;
  return true;
}

/**
 * Optimize a ribbon rig (or a character instance) in place.
 * @param {object} rigOrInstance rig returned by createRibbonCharacterRig, or an instance from createRibbonCharacterInstance
 * @param {object} [options]
 * @param {boolean} [options.disposeSources=true] dispose per-instance source geometries that nothing references any more
 * @returns {{ mergedMeshes: number, removedMeshes: number, drawCallsBefore: number, drawCallsAfter: number, frames: number }}
 */
export function optimizeRigForArena(rigOrInstance, options = {}) {
  const rig = rigOrInstance && rigOrInstance.rig ? rigOrInstance.rig : rigOrInstance;
  const stats = { mergedMeshes: 0, removedMeshes: 0, drawCallsBefore: 0, drawCallsAfter: 0, frames: 0, disposedGeometries: 0 };
  if (!rig || !rig.root) return stats;
  const root = rig.root;
  const THREE_Matrix4 = root.matrixWorld.constructor;
  const disposeSources = options.disposeSources !== false;

  root.updateMatrixWorld(true);

  // Protected subtrees / nodes: facial expressions and eyes.
  const protectedNodes = new Set();
  if (rig.expressionRoot) protectedNodes.add(rig.expressionRoot);
  for (const e of Object.values(rig.eyes || {})) if (e) protectedNodes.add(e);
  for (const e of Object.values(rig.expressionParts || {})) if (e && e.isObject3D) protectedNodes.add(e);
  const isProtected = (obj) => {
    let o = obj;
    while (o) {
      if (protectedNodes.has(o) || (o.userData && o.userData.expressionPart)) return true;
      if (typeof o.name === "string" && (o.name === "facialExpressions" || o.name.startsWith("expr_"))) return true;
      if (o === root) break;
      o = o.parent;
    }
    return false;
  };

  // Rigid frames: nodes whose transform can change independently.
  const frames = new Set([root]);
  for (const j of Object.values(rig.joints || {})) if (j) frames.add(j);
  if (rig.capAnchor) frames.add(rig.capAnchor);
  root.traverse((o) => {
    if (o.userData && o.userData.animatedTag) frames.add(o);
  });
  for (const n of rig.animatedNodes || []) if (n) frames.add(n);

  const countVisibleMeshes = () => {
    let n = 0;
    root.traverse((o) => { if (o.isMesh && isEffectivelyVisible(o, null)) n += 1; });
    return n;
  };
  stats.drawCallsBefore = countVisibleMeshes();

  // Shared geometries (engine cache) must never be disposed.
  const sharedGeometries = new Set();
  for (const m of rig.anatomicalMeshes || []) if (m && m.geometry) sharedGeometries.add(m.geometry);

  const removedGeometries = new Set();
  const invFrame = new THREE_Matrix4();
  const rel = new THREE_Matrix4();

  for (const frame of frames) {
    // Gather candidate meshes in this frame's rigid subtree (stop at nested frames / hidden nodes / protected nodes).
    const candidates = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (frames.has(child) && child !== frame) continue;
        if (protectedNodes.has(child)) continue;
        if (child.visible === false) continue;
        if (child.isMesh) {
          if (isProtected(child)) continue;
          if (!geometryMergeable(child)) continue;
          candidates.push(child);
          // meshes rarely have mesh children; include static visible ones too
        }
        visit(child);
      }
    };
    visit(frame);
    if (candidates.length < 2) continue;

    const buckets = new Map();
    for (const mesh of candidates) {
      const key = [
        mesh.material.uuid,
        mesh.castShadow ? 1 : 0,
        mesh.receiveShadow ? 1 : 0,
        mesh.renderOrder,
        mesh.layers.mask,
        mesh.geometry.attributes.uv ? 1 : 0,
      ].join("|");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(mesh);
    }

    invFrame.copy(frame.matrixWorld).invert();
    let bucketIdx = 0;
    for (const list of buckets.values()) {
      bucketIdx += 1;
      if (list.length < 2) continue;
      const merged = mergeMeshes(list, invFrame, rel, THREE_Matrix4);
      if (!merged) continue;
      const src = list[0];
      const MeshCtor = src.constructor;
      const out = new MeshCtor(merged.geometry, src.material);
      out.name = `arenaMerged_${frame.name || "frame"}_${bucketIdx}`;
      out.castShadow = src.castShadow;
      out.receiveShadow = src.receiveShadow;
      out.renderOrder = src.renderOrder;
      out.layers.mask = src.layers.mask;
      out.frustumCulled = src.frustumCulled;
      out.userData = { arenaMerged: true, sources: list.map((m) => m.name) };
      for (const m of list) {
        if (m.userData && m.userData.ribbonId && m.geometry) sharedGeometries.add(m.geometry);
        if (m.geometry) removedGeometries.add(m.geometry);
        if (m.parent) m.parent.remove(m);
        stats.removedMeshes += 1;
      }
      frame.add(out);
      stats.mergedMeshes += 1;
    }
    stats.frames += 1;
  }

  if (disposeSources && removedGeometries.size) {
    const stillUsed = new Set();
    root.traverse((o) => { if (o.geometry) stillUsed.add(o.geometry); });
    for (const g of removedGeometries) {
      if (stillUsed.has(g) || sharedGeometries.has(g)) continue;
      try { g.dispose(); stats.disposedGeometries += 1; } catch { /* ignore */ }
    }
  }

  root.updateMatrixWorld(true);
  stats.drawCallsAfter = countVisibleMeshes();
  return stats;
}

function mergeMeshes(list, invFrame, rel, Matrix4) {
  const parts = [];
  let totalVerts = 0;
  let totalIdx = 0;
  let hasUv = Boolean(list[0].geometry.attributes.uv);
  for (const mesh of list) {
    const g = mesh.geometry;
    const vCount = g.attributes.position.count;
    const iCount = g.index ? g.index.count : vCount;
    parts.push({ mesh, vCount, iCount });
    totalVerts += vCount;
    totalIdx += iCount;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = hasUv ? new Float32Array(totalVerts * 2) : null;
  const IndexArray = totalVerts > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(totalIdx);

  const normalMat = new Matrix4(); // reused as 4x4; normal transform uses inverse-transpose of rel
  let vOff = 0;
  let iOff = 0;
  for (const { mesh, vCount, iCount } of parts) {
    const g = mesh.geometry;
    rel.multiplyMatrices(invFrame, mesh.matrixWorld);
    const e = rel.elements;
    // inverse transpose of upper-left 3x3
    normalMat.copy(rel).invert();
    const n = normalMat.elements; // column-major inverse; transpose => use rows as columns
    const det = rel.determinant();
    const flip = det < 0;

    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < vCount; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const o = (vOff + i) * 3;
      positions[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      positions[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      positions[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      // (M^-1)^T * n  == rows of M^-1 dotted
      let tx = n[0] * nx + n[1] * ny + n[2] * nz;
      let ty = n[4] * nx + n[5] * ny + n[6] * nz;
      let tz = n[8] * nx + n[9] * ny + n[10] * nz;
      const len = Math.hypot(tx, ty, tz) || 1;
      normals[o] = tx / len; normals[o + 1] = ty / len; normals[o + 2] = tz / len;
      if (uvs) {
        uvs[(vOff + i) * 2] = uv ? uv.getX(i) : 0;
        uvs[(vOff + i) * 2 + 1] = uv ? uv.getY(i) : 0;
      }
    }
    const idx = g.index;
    for (let i = 0; i < iCount; i += 3) {
      const a = idx ? idx.getX(i) : i;
      const b = i + 1 < iCount ? (idx ? idx.getX(i + 1) : i + 1) : a;
      const c = i + 2 < iCount ? (idx ? idx.getX(i + 2) : i + 2) : a;
      indices[iOff + i] = a + vOff;
      indices[iOff + i + 1] = (flip ? c : b) + vOff;
      indices[iOff + i + 2] = (flip ? b : c) + vOff;
    }
    vOff += vCount;
    iOff += iCount;
  }

  const geometry = new list[0].geometry.constructor();
  const Attr = list[0].geometry.attributes.position.constructor;
  geometry.setAttribute("position", new Attr(positions, 3));
  geometry.setAttribute("normal", new Attr(normals, 3));
  if (uvs) geometry.setAttribute("uv", new Attr(uvs, 2));
  const IdxAttr = list[0].geometry.index ? list[0].geometry.index.constructor : null;
  if (IdxAttr) geometry.setIndex(new IdxAttr(indices, 1));
  else {
    const BufAttr = Attr;
    geometry.setIndex(new BufAttr(indices, 1));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  geometry.userData = { arenaMerged: true };
  return { geometry };
}

export const mergeStaticBoneMeshes = optimizeRigForArena;

/**
 * Collapse a rig's remaining static meshes into one THREE.BatchedMesh per
 * (material, shadow flags) so each material costs a single multi-draw call per
 * fighter regardless of which bone the pieces ride on. Source meshes stay in
 * the graph (as transform drivers) with `visible = false`, flagged
 * `userData.arenaBatchDriver`, so animation, cape sway and expressions keep
 * working unchanged. Call `batch.update()` once per frame before rendering.
 *
 * Requires WebGL2 multi-draw (WEBGL_multi_draw) to actually reduce draw calls;
 * callers should check `renderer.extensions.has("WEBGL_multi_draw")` first.
 */
export function createRigDrawBatch(THREE, rigOrInstance, options = {}) {
  const rig = rigOrInstance && rigOrInstance.rig ? rigOrInstance.rig : rigOrInstance;
  const root = rig.root;
  root.updateMatrixWorld(true);

  const protectedNodes = new Set();
  if (rig.expressionRoot) protectedNodes.add(rig.expressionRoot);
  for (const e of Object.values(rig.eyes || {})) if (e) protectedNodes.add(e);
  const isProtected = (obj) => {
    let o = obj;
    while (o) {
      if (protectedNodes.has(o) || (o.userData && o.userData.expressionPart)) return true;
      if (typeof o.name === "string" && (o.name === "facialExpressions" || o.name.startsWith("expr_"))) return true;
      if (o === root) break;
      o = o.parent;
    }
    return false;
  };

  const groups = new Map();
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) {
    if (isProtected(mesh)) continue;
    if (!mesh.visible) continue; // hidden variants stay as-is (never drawn)
    if (!geometryMergeable(mesh)) continue;
    const key = [mesh.material.uuid, mesh.castShadow ? 1 : 0, mesh.receiveShadow ? 1 : 0, mesh.renderOrder, mesh.layers.mask].join("|");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  }

  const batches = [];
  const entries = [];
  const invRoot = new THREE.Matrix4();
  for (const list of groups.values()) {
    if (list.length < 2 && !options.batchSingles) continue;
    let verts = 0;
    let idx = 0;
    for (const m of list) {
      const g = m.geometry;
      verts += g.attributes.position.count;
      idx += g.index ? g.index.count : g.attributes.position.count;
    }
    const src = list[0];
    const batch = new THREE.BatchedMesh(list.length, verts, Math.max(idx, 1), src.material);
    batch.name = `arenaBatch_${batches.length}`;
    batch.castShadow = src.castShadow;
    batch.receiveShadow = src.receiveShadow;
    batch.renderOrder = src.renderOrder;
    batch.layers.mask = src.layers.mask;
    batch.frustumCulled = false;
    batch.perObjectFrustumCulled = false;
    batch.matrixAutoUpdate = false;
    batch.userData = { arenaBatch: true };
    for (const m of list) {
      const gid = batch.addGeometry(m.geometry);
      const iid = batch.addInstance(gid);
      entries.push({ mesh: m, batch, iid });
      m.visible = false;
      m.userData = { ...(m.userData || {}), arenaBatchDriver: true };
    }
    root.add(batch);
    batches.push(batch);
  }

  const ancestorsVisible = (obj) => {
    let o = obj.parent;
    while (o) {
      if (o.visible === false) return false;
      if (o === root) break;
      o = o.parent;
    }
    return root.visible !== false;
  };

  function update() {
    root.updateMatrixWorld(true);
    invRoot.copy(root.matrixWorld).invert();
    for (const e of entries) {
      const local = e.mesh.matrixWorld;
      e.batch.setMatrixAt(e.iid, _tmp.multiplyMatrices(invRoot, local));
      e.batch.setVisibleAt(e.iid, ancestorsVisible(e.mesh));
    }
  }
  const _tmp = new THREE.Matrix4();
  update();

  function dispose() {
    for (const b of batches) {
      if (b.parent) b.parent.remove(b);
      try { b.dispose(); } catch { /* ignore */ }
    }
    batches.length = 0;
    entries.length = 0;
  }

  return { batches, update, dispose, instanceCount: entries.length };
}

/**
 * Stage-wide draw batcher: one THREE.BatchedMesh per (material, shadow flags,
 * renderOrder, layers) shared by EVERY fighter on the arena stage, so a material
 * costs one multi-draw call for the whole crowd instead of one per fighter.
 *
 * Each fighter's static meshes (after optimizeRigForArena) become batch
 * instances and stay in the rig as hidden transform drivers
 * (`visible = false`, `userData.arenaBatchDriver = true`), so animation, cape
 * sway and facial expressions are untouched. Call `update()` once per frame
 * before rendering. Requires WEBGL_multi_draw to reduce draw calls.
 */
export function createArenaDrawBatcher(THREE, scene, options = {}) {
  const initialInstances = options.maxInstances || 32;
  const initialVerticesCap = options.maxVertices || 65536;
  const initialIndicesCap = options.maxIndices || 196608;
  const nextPow2 = (n) => {
    let p = 1;
    while (p < n) p <<= 1;
    return p;
  };
  const groups = new Map(); // key -> { batch, geometryIds: Map<BufferGeometry, number> }
  const fighters = new Map(); // key -> entries[]
  const failed = new Set();

  const isProtectedFactory = (rig) => {
    const protectedNodes = new Set();
    if (rig.expressionRoot) protectedNodes.add(rig.expressionRoot);
    for (const e of Object.values(rig.eyes || {})) if (e) protectedNodes.add(e);
    const root = rig.root;
    return (obj) => {
      let o = obj;
      while (o) {
        if (protectedNodes.has(o) || (o.userData && o.userData.expressionPart)) return true;
        if (typeof o.name === "string" && (o.name === "facialExpressions" || o.name.startsWith("expr_"))) return true;
        if (o === root) break;
        o = o.parent;
      }
      return false;
    };
  };

  function groupFor(mesh, key) {
    let g = groups.get(key);
    if (g) return g;
    if (failed.has(key)) return null;
    const geo = mesh.geometry;
    const vCount = geo?.attributes?.position?.count || 256;
    const iCount = geo?.index ? geo.index.count : vCount;
    const initVerts = Math.max(2048, Math.min(initialVerticesCap, nextPow2(vCount * 4)));
    const initIdx = Math.max(6144, Math.min(initialIndicesCap, nextPow2(iCount * 4)));
    const batch = new THREE.BatchedMesh(initialInstances, initVerts, initIdx, mesh.material);
    batch.name = `arenaStageBatch_${groups.size}`;
    batch.castShadow = mesh.castShadow;
    batch.receiveShadow = mesh.receiveShadow;
    batch.renderOrder = mesh.renderOrder;
    batch.layers.mask = mesh.layers.mask;
    batch.frustumCulled = false;
    batch.perObjectFrustumCulled = false;
    batch.matrixAutoUpdate = false;
    batch.userData = { arenaBatch: true };
    scene.add(batch);
    g = { batch, geometryIds: new Map(), live: 0, capVerts: initVerts, capIdx: initIdx };
    groups.set(key, g);
    return g;
  }

  function addFighter(fighterKey, rigOrInstance) {
    const rig = rigOrInstance && rigOrInstance.rig ? rigOrInstance.rig : rigOrInstance;
    if (!rig || !rig.root || fighters.has(fighterKey)) return;
    const root = rig.root;
    root.updateMatrixWorld(true);
    const isProtected = isProtectedFactory(rig);
    const entries = [];
    const meshes = [];
    root.traverse((o) => { if (o.isMesh && !o.isBatchedMesh) meshes.push(o); });
    for (const mesh of meshes) {
      if (isProtected(mesh)) continue;
      if (!mesh.visible) continue;
      if (!geometryMergeable(mesh)) continue;
      const key = [mesh.material.uuid, mesh.castShadow ? 1 : 0, mesh.receiveShadow ? 1 : 0, mesh.renderOrder, mesh.layers.mask].join("|");
      const g = groupFor(mesh, key);
      if (!g) continue;
      let gid = g.geometryIds.get(mesh.geometry);
      let iid;
      try {
        if (gid === undefined) {
          const vNeed = mesh.geometry.attributes.position.count;
          const iNeed = mesh.geometry.index ? mesh.geometry.index.count : vNeed;
          if (
            typeof g.batch.setGeometrySize === "function" &&
            (g.batch.unusedVertexCount < vNeed || g.batch.unusedIndexCount < iNeed)
          ) {
            let newVerts = g.capVerts;
            let newIdx = g.capIdx;
            while (newVerts - (g.capVerts - g.batch.unusedVertexCount) < vNeed) newVerts *= 2;
            while (newIdx - (g.capIdx - g.batch.unusedIndexCount) < iNeed) newIdx *= 2;
            g.batch.setGeometrySize(newVerts, newIdx);
            g.capVerts = newVerts;
            g.capIdx = newIdx;
          }
          gid = g.batch.addGeometry(mesh.geometry);
          g.geometryIds.set(mesh.geometry, gid);
        }
        if (
          typeof g.batch.setInstanceCount === "function" &&
          g.batch.instanceCount >= g.batch.maxInstanceCount
        ) {
          g.batch.setInstanceCount(g.batch.maxInstanceCount * 2);
        }
        iid = g.batch.addInstance(gid);
      } catch (err) {
        // Out of reserved batch space: leave this mesh as a normal draw.
        continue;
      }
      entries.push({ mesh, root, group: g, gid, iid, geometry: mesh.geometry });
      g.live += 1;
      mesh.visible = false;
      mesh.userData = { ...(mesh.userData || {}), arenaBatchDriver: true };
    }
    fighters.set(fighterKey, entries);
  }

  function removeFighter(fighterKey) {
    const entries = fighters.get(fighterKey);
    if (!entries) return;
    fighters.delete(fighterKey);
    for (const e of entries) {
      try { e.group.batch.deleteInstance(e.iid); } catch { /* ignore */ }
      e.group.live -= 1;
      e.mesh.visible = true;
      if (e.mesh.userData) delete e.mesh.userData.arenaBatchDriver;
    }
    // Drop geometries no longer instanced by any fighter, and empty batches.
    for (const [key, g] of groups) {
      const used = new Set();
      for (const list of fighters.values()) for (const e of list) if (e.group === g) used.add(e.geometry);
      for (const [geo, gid] of g.geometryIds) {
        if (!used.has(geo)) {
          try { g.batch.deleteGeometry(gid); } catch { /* ignore */ }
          g.geometryIds.delete(geo);
        }
      }
      if (g.live <= 0) {
        if (g.batch.parent) g.batch.parent.remove(g.batch);
        try { g.batch.dispose(); } catch { /* ignore */ }
        groups.delete(key);
      }
    }
  }

  const effectivelyVisible = (mesh) => {
    let o = mesh.parent;
    while (o) {
      if (o.visible === false) return false;
      o = o.parent;
    }
    return true;
  };

  function update() {
    for (const list of fighters.values()) {
      if (!list.length) continue;
      const root = list[0].root;
      root.updateMatrixWorld(true);
      const rootVisible = isAttachedAndVisible(root);
      for (const e of list) {
        e.group.batch.setMatrixAt(e.iid, e.mesh.matrixWorld);
        e.group.batch.setVisibleAt(e.iid, rootVisible && effectivelyVisible(e.mesh));
      }
    }
  }

  function isAttachedAndVisible(root) {
    let o = root;
    let inScene = false;
    while (o) {
      if (o.visible === false) return false;
      if (o === scene) inScene = true;
      o = o.parent;
    }
    return inScene;
  }

  function dispose() {
    for (const key of [...fighters.keys()]) removeFighter(key);
    for (const g of groups.values()) {
      if (g.batch.parent) g.batch.parent.remove(g.batch);
      try { g.batch.dispose(); } catch { /* ignore */ }
    }
    groups.clear();
  }

  return {
    addFighter,
    removeFighter,
    update,
    dispose,
    get batchCount() { return groups.size; },
    get fighterCount() { return fighters.size; },
  };
}
