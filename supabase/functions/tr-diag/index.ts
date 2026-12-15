// Retired on 15 Dec 2026: this temporary diagnostic function is no longer used. It now only answers "410 Gone" (kept as a stub instead of leaving old code live).
Deno.serve(() => new Response(JSON.stringify({ ok: false, error: "retired" }), { status: 410, headers: { "Content-Type": "application/json" } }));
