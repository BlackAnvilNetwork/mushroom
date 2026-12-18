/** Vector world map from Natural Earth 110m. No tile server required. */

const ATLAS_URL = "https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json";
let atlasPromise = null;

function decodeArcs(topology) {
  const { scale, translate } = topology.transform || { scale: [1, 1], translate: [0, 0] };
  return topology.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

function ringCoords(arcs, indexes) {
  const coords = [];
  for (const index of indexes) {
    const arc = index < 0 ? arcs[~index].slice().reverse() : arcs[index];
    if (!arc) continue;
    coords.push(...(coords.length ? arc.slice(1) : arc));
  }
  return coords;
}

function geometryRings(arcs, geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return geometry.arcs.map((ring) => ringCoords(arcs, ring));
  if (geometry.type === "MultiPolygon") return geometry.arcs.flatMap((polygon) => polygon.map((ring) => ringCoords(arcs, ring)));
  return [];
}

export function projectPoint(lat, lon, width, height) {
  return {
    x: ((Number(lon) + 180) / 360) * width,
    y: ((90 - Number(lat)) / 180) * height,
  };
}

function pathFromRings(rings, width, height) {
  return rings
    .map((ring) =>
      ring
        .map(([lon, lat], index) => {
          const { x, y } = projectPoint(lat, lon, width, height);
          return `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(""),
    )
    .filter(Boolean)
    .map((d) => `${d}Z`)
    .join("");
}

export async function loadAtlas() {
  if (!atlasPromise) {
    atlasPromise = fetch(ATLAS_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`Atlas HTTP ${response.status}`);
        return response.json();
      })
      .then((topology) => {
        const arcs = decodeArcs(topology);
        const geometries = topology.objects?.countries?.geometries || [];
        return geometries.map((geometry) => geometryRings(arcs, geometry)).filter((rings) => rings.length);
      })
      .catch((error) => {
        atlasPromise = null;
        throw error;
      });
  }
  return atlasPromise;
}

export function landPaths(countries, width, height) {
  return countries.map((rings) => pathFromRings(rings, width, height)).filter(Boolean);
}
