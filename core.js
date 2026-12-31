// Bridge to the Blood logic in core.wasm. The JSON shapes are defined in ../types.blood.
let module, core

async function start() {
  core = (await WebAssembly.instantiate(module, {})).exports
  core.__wasm_call_ctors?.()
}

/** Loads core.wasm. `source` is a Response promise in the browser, or bytes in tests. */
export async function loadCore(source = fetch('./core.wasm')) {
  const got = await source
  module = await WebAssembly.compile(got instanceof Response ? await got.arrayBuffer() : got)
  await start()
}

function call(name, value) {
  const input = new TextEncoder().encode(JSON.stringify(value))
  let room = 64 * 1024
  try {
    for (;;) {
      const p = core.blood_alloc(input.length, 16) >>> 0
      const out = core.blood_alloc(room, 16) >>> 0
      if (!p || !out) throw new Error('out of memory')
      new Uint8Array(core.memory.buffer, p, input.length).set(input)
      const n = core[name](p, input.length, out, room)
      const text = n >= 0 ? new TextDecoder().decode(new Uint8Array(core.memory.buffer, out, n)) : ''
      core.blood_free(p, input.length)
      core.blood_free(out, room)
      if (n >= 0) {
        const result = JSON.parse(text)
        if (result.error) throw new Error(`${name}: ${result.error}`)
        return result
      }
      room = -n
    }
  } catch (e) {
    // A trapped instance refuses further calls, so replace it before reporting the failure.
    if (e instanceof WebAssembly.RuntimeError) start()
    throw e
  }
}

/** @returns the Entry described in types.blood */
export const parseEntry = (text, today, rules) => call('bk_parse', { text, today, rules })
/** @returns the Summary described in types.blood */
export const summarize = (input) => call('bk_summarize', input)
