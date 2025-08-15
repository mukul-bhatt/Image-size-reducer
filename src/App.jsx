import React, { useRef, useState, useMemo, useEffect } from "react";

const BRAND = "SnapSqueeze";
const TAGLINE = "Free Image Resizer & Compressor";

// Default export so the canvas can render it directly
export default function SnapSqueezeApp() {
  const fileInputRef = useRef(null);
  const [files, setFiles] = useState([]); // [{file, url, name, size}]
  const [outputs, setOutputs] = useState({}); // key: name -> {blob, url, name, size}
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState([]);

  useEffect(() => {
    document.title = `${BRAND} — ${TAGLINE}`;
  }, []);

  // Global controls
  const [mode, setMode] = useState("dimensions"); // 'dimensions' | 'percent'
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [keepAspect, setKeepAspect] = useState(true);
  const [percent, setPercent] = useState(50);
  const [format, setFormat] = useState("auto"); // auto | jpeg | png | webp | gif (static)
  const [quality, setQuality] = useState(0.9); // 0..1 applies to jpeg/webp only
  const [stripExif, setStripExif] = useState(true);
  const [fitMode, setFitMode] = useState("contain"); // contain | cover | stretch

  const addMsg = (t) => setMessages((m) => [t, ...m].slice(0, 4));

  const onPick = (e) => {
    const list = Array.from(e.target.files || []);
    if (!list.length) return;
    const mapped = list.map((f) => ({
      file: f,
      url: URL.createObjectURL(f),
      name: f.name,
      size: f.size,
      type: f.type || "",
    }));
    setFiles((prev) => [...prev, ...mapped]);
    addMsg(`${list.length} file(s) added`);
    e.target.value = ""; // allow re-adding same files
  };

  const removeFile = (name) => {
    setFiles((prev) => prev.filter((x) => x.name !== name));
    setOutputs((prev) => {
      const c = { ...prev };
      if (c[name]?.url) URL.revokeObjectURL(c[name].url);
      delete c[name];
      return c;
    });
  };

  const clearAll = () => {
    files.forEach((f) => URL.revokeObjectURL(f.url));
    Object.values(outputs).forEach((o) => o?.url && URL.revokeObjectURL(o.url));
    setFiles([]);
    setOutputs({});
  };

  const prettyBytes = (n) => {
    if (n === 0) return "0 B";
    const u = ["B", "KB", "MB", "GB"]; let i = Math.floor(Math.log(n)/Math.log(1024));
    return `${(n/Math.pow(1024,i)).toFixed(i===0?0:2)} ${u[i]}`;
  };

  const pickMime = (origMime) => {
    if (format !== "auto") {
      return format === "jpeg" ? "image/jpeg" :
             format === "png" ? "image/png" :
             format === "webp" ? "image/webp" :
             format === "gif" ? "image/gif" : origMime || "image/jpeg";
    }
    // Auto: keep original when supported, prefer jpeg for photos
    if (origMime?.includes("png") || origMime?.includes("gif")) return origMime;
    if (origMime?.includes("webp")) return "image/webp";
    return "image/jpeg";
  };

  const processOne = async (item) => {
    const inputFile = item.file;
    const mimeOut = pickMime(inputFile.type);
    // Load image
    const srcUrl = item.url;
    let bitmap;
    try {
      if ("createImageBitmap" in window) {
        bitmap = await createImageBitmap(inputFile);
      } else {
        bitmap = await new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = srcUrl;
        });
      }
    } catch (e) {
      addMsg(`Failed to decode ${inputFile.name}`);
      console.error(e);
      return null;
    }

    // Compute target dimensions
    const inW = bitmap.width; const inH = bitmap.height;
    let outW = inW, outH = inH;

    if (mode === "percent") {
      const p = Math.max(1, Math.min(1000, percent));
      outW = Math.round((inW * p) / 100);
      outH = Math.round((inH * p) / 100);
    } else {
      const W = Math.max(1, Number(width) || inW);
      const H = Math.max(1, Number(height) || inH);
      if (fitMode === "stretch") {
        outW = W; outH = H;
      } else if (fitMode === "contain") {
        const scale = Math.min(W / inW, H / inH);
        outW = Math.max(1, Math.round(inW * scale));
        outH = Math.max(1, Math.round(inH * scale));
      } else { // cover
        const scale = Math.max(W / inW, H / inH);
        outW = Math.max(1, Math.round(inW * scale));
        outH = Math.max(1, Math.round(inH * scale));
      }
      if (keepAspect && fitMode === "stretch") {
        // If keepAspect is on but stretch was chosen, prefer contain-like behavior
        const scale = Math.min(W / inW, H / inH);
        outW = Math.max(1, Math.round(inW * scale));
        outH = Math.max(1, Math.round(inH * scale));
      }
    }

    // Draw to canvas
    const canvas = document.createElement("canvas");
    canvas.width = outW; canvas.height = outH;
    const ctx = canvas.getContext("2d", { alpha: true });
    // High quality scaling hints
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // For cover mode, we need to crop to exact WxH when scaled larger
    if (mode === "dimensions" && fitMode === "cover") {
      // Compute crop rectangle on the scaled image to end exactly at target W x H
      canvas.width = Number(width) || outW;
      canvas.height = Number(height) || outH;
      const targetW = canvas.width;
      const targetH = canvas.height;
      const scale = Math.max(targetW / inW, targetH / inH);
      const scaledW = inW * scale;
      const scaledH = inH * scale;
      const dx = (targetW - scaledW) / 2;
      const dy = (targetH - scaledH) / 2;
      ctx.drawImage(bitmap, dx, dy, scaledW, scaledH);
    } else {
      ctx.drawImage(bitmap, 0, 0, outW, outH);
    }

    // Export
    const q = Math.max(0.01, Math.min(1, quality));
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mimeOut, q));
    if (!blob) { addMsg(`Failed to encode ${inputFile.name}`); return null; }

    const ext = mimeOut.includes("png") ? ".png" : mimeOut.includes("webp") ? ".webp" : mimeOut.includes("gif") ? ".gif" : ".jpg";
    const base = inputFile.name.replace(/\.[^.]+$/, "");
    const outName = `${base}_reduced${ext}`;
    const url = URL.createObjectURL(blob);
    return { name: outName, size: blob.size, url, blob, mime: mimeOut, inSize: inputFile.size };
  };

  const processAll = async () => {
    if (!files.length) return;
    setBusy(true);
    setOutputs({});
    for (const item of files) {
      // eslint-disable-next-line no-await-in-loop
      const out = await processOne(item);
      if (out) {
        setOutputs((prev) => ({ ...prev, [item.name]: out }));
      }
    }
    setBusy(false);
    addMsg("Processing complete");
  };

  const downloadOne = (o) => {
    const a = document.createElement("a");
    a.href = o.url; a.download = o.name; a.click();
  };

  const downloadAll = () => {
    // Fallback: trigger individual downloads (ZIP would need a library)
    Object.values(outputs).forEach((o, i) => setTimeout(() => downloadOne(o), i * 200));
  };

  const hasOutputs = Object.keys(outputs).length > 0;

  return (
    <div className="min-h-screen w-full bg-gray-50 text-gray-900">
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <h1 className="text-2xl font-bold tracking-tight">{BRAND} — {TAGLINE}</h1>
          <div className="flex gap-2">
            <button onClick={() => fileInputRef.current?.click()} className="px-4 py-2 rounded-2xl bg-gray-900 text-white shadow">Upload</button>
            <button onClick={clearAll} className="px-4 py-2 rounded-2xl bg-white border shadow">Clear</button>
            <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={onPick} className="hidden" />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Controls */}
        <section className="lg:col-span-1">
          <div className="bg-white rounded-2xl shadow p-4 space-y-4">
            <h2 className="text-lg font-semibold">Settings</h2>
            <div className="flex items-center gap-3">
              <label className={`px-3 py-1 rounded-2xl border ${mode==='dimensions'?'bg-gray-900 text-white':'bg-white'}`}> 
                <input type="radio" name="mode" className="hidden" checked={mode==='dimensions'} onChange={()=>setMode('dimensions')} />
                By dimensions
              </label>
              <label className={`px-3 py-1 rounded-2xl border ${mode==='percent'?'bg-gray-900 text-white':'bg-white'}`}>
                <input type="radio" name="mode" className="hidden" checked={mode==='percent'} onChange={()=>setMode('percent')} />
                By percent
              </label>
            </div>

            {mode === 'dimensions' ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm">Width (px)</label>
                  <input type="number" className="w-full mt-1 px-3 py-2 rounded-xl border" value={width} onChange={(e)=>setWidth(e.target.value)} />
                </div>
                <div>
                  <label className="text-sm">Height (px)</label>
                  <input type="number" className="w-full mt-1 px-3 py-2 rounded-xl border" value={height} onChange={(e)=>setHeight(e.target.value)} />
                </div>
                <div className="col-span-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input id="keep" type="checkbox" checked={keepAspect} onChange={(e)=>setKeepAspect(e.target.checked)} />
                    <label htmlFor="keep" className="text-sm">Keep aspect ratio</label>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm">Fit</span>
                    <select className="px-3 py-2 rounded-xl border" value={fitMode} onChange={(e)=>setFitMode(e.target.value)}>
                      <option value="contain">Contain</option>
                      <option value="cover">Cover (crop)</option>
                      <option value="stretch">Stretch</option>
                    </select>
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="text-sm">Scale (%)</label>
                <input type="range" min={1} max={200} step={1} value={percent} onChange={(e)=>setPercent(Number(e.target.value))} className="w-full" />
                <div className="text-sm text-gray-600">{percent}%</div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm">Output format</label>
                <select className="w-full mt-1 px-3 py-2 rounded-xl border" value={format} onChange={(e)=>setFormat(e.target.value)}>
                  <option value="auto">Auto</option>
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                  <option value="webp">WebP</option>
                  <option value="gif">GIF (static)</option>
                </select>
              </div>
              <div>
                <label className="text-sm">Quality (JPEG/WebP)</label>
                <input type="range" min={1} max={100} step={1} value={Math.round(quality*100)} onChange={(e)=>setQuality(Number(e.target.value)/100)} className="w-full" />
                <div className="text-sm text-gray-600">{Math.round(quality*100)}%</div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input id="exif" type="checkbox" checked={stripExif} onChange={(e)=>setStripExif(e.target.checked)} />
              <label htmlFor="exif" className="text-sm">Strip EXIF metadata (re-encode)</label>
            </div>

            <div className="flex gap-2 pt-2">
              <button disabled={!files.length || busy} onClick={processAll} className={`px-4 py-2 rounded-2xl text-white shadow ${busy? 'bg-gray-400':'bg-green-600 hover:bg-green-700'}`}>
                {busy ? 'Processing…' : 'Process All'}
              </button>
              {hasOutputs && (
                <button onClick={downloadAll} className="px-4 py-2 rounded-2xl bg-white border shadow">Download All</button>
              )}
            </div>

            <div className="pt-4 space-y-1 text-sm text-gray-600">
              {messages.map((m,i)=> <div key={i}>• {m}</div>)}
            </div>
          </div>
        </section>

        {/* Queue & Results */}
        <section className="lg:col-span-2 space-y-6">
          {/* Queue */}
          <div className="bg-white rounded-2xl shadow p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold">Queue ({files.length})</h2>
              <label className="px-3 py-2 rounded-2xl border bg-white cursor-pointer">
                <input type="file" accept="image/*" multiple onChange={onPick} className="hidden" />Add images
              </label>
            </div>
            {files.length === 0 ? (
              <div className="border-2 border-dashed rounded-2xl p-8 text-center text-gray-500">
                Drag & drop images here or click <button onClick={()=>fileInputRef.current?.click()} className="underline">upload</button>
              </div>
            ) : (
              <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {files.map((f) => (
                  <li key={f.name} className="border rounded-2xl overflow-hidden">
                    <div className="aspect-video bg-gray-100">
                      <img src={f.url} alt={f.name} className="w-full h-full object-cover" loading="lazy" />
                    </div>
                    <div className="p-3">
                      <div className="font-medium truncate" title={f.name}>{f.name}</div>
                      <div className="text-sm text-gray-600">{prettyBytes(f.size)} · {f.type || 'image'}</div>
                      <div className="pt-2 flex gap-2">
                        <button onClick={()=>removeFile(f.name)} className="px-3 py-1 rounded-xl bg-white border">Remove</button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Results */}
          <div className="bg-white rounded-2xl shadow p-4">
            <h2 className="text-lg font-semibold mb-3">Results ({Object.keys(outputs).length})</h2>
            {!hasOutputs ? (
              <div className="text-gray-500">No outputs yet. Choose settings and click <span className="font-medium">Process All</span>.</div>
            ) : (
              <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {files.map((f) => {
                  const o = outputs[f.name];
                  return (
                    <li key={f.name} className="border rounded-2xl overflow-hidden">
                      <div className="aspect-video bg-gray-100">
                        <img src={o?.url || f.url} alt={o?.name || f.name} className="w-full h-full object-cover" loading="lazy" />
                      </div>
                      <div className="p-3">
                        <div className="font-medium truncate" title={o?.name || f.name}>{o?.name || f.name}</div>
                        <div className="text-sm text-gray-600 flex flex-wrap gap-x-3 gap-y-1">
                          <span>Original: {prettyBytes(f.size)}</span>
                          {o && <span>Output: {prettyBytes(o.size)}</span>}
                          {o && <span>Saved: {((1 - o.size / f.size) * 100).toFixed(1)}%</span>}
                        </div>
                        <div className="pt-2 flex gap-2">
                          {o ? (
                            <>
                              <button onClick={()=>downloadOne(o)} className="px-3 py-1 rounded-xl bg-gray-900 text-white">Download</button>
                              <a href={o.url} target="_blank" rel="noreferrer" className="px-3 py-1 rounded-xl bg-white border">Open</a>
                            </>
                          ) : (
                            <div className="text-sm text-gray-500">Pending…</div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </main>

      <footer className="max-w-6xl mx-auto px-4 py-8 text-sm text-gray-500">
        <p>{BRAND} processes images locally in your browser via the Canvas API. Animated GIFs are flattened to a single frame when exporting to GIF.</p>
      </footer>
    </div>
  );
}
