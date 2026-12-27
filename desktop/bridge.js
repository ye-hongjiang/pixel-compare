// Embedded only in the native application. The host resolves native paths.
async function runDesktop(start) {
    const edge = window.chrome?.webview
    const port = edge || window.webkit.messageHandlers.pixel
    const pending = new Map()
    const watches = new Map()
    let sequence = 0, drop, maximize
    function request(op, ...args) {
        return new Promise((resolve,reject) => {
            const id = ++sequence
            pending.set(id,{resolve,reject})
            port.postMessage(JSON.stringify([id,op,...args]))
        })
    }
    window.pixelReply = ([id,value,error]) => {
        if (id === 'drop') return drop?.(...value)
        if (id === 'maximize') return maximize?.(value)
        if (id === 'change') return watches.get(value)?.()
        if (id === 'closing') {
            window.dispatchEvent(new Event('beforeunload'))
            return request('closed')
        }
        const call = pending.get(id)
        pending.delete(id)
        if (error) call?.reject(new Error(error))
        else call?.resolve(value)
    }
    if (edge) {
        edge.addEventListener('message', e => window.pixelReply(e.data))
        window.addEventListener('drop', e => {
            const files = Array.from(e.dataTransfer?.files || [])
            // Leave tab/history drags and the existing too-many-files error to the UI.
            if (!files.length || files.length > 2) return
            e.preventDefault()
            e.stopImmediatePropagation()
            const pane = e.target.closest('#left,#right,#diff,#home')
            pane?.classList.remove('over')
            if (!pane || !e.isTrusted || document.querySelector('#box').open) return
            edge.postMessageWithAdditionalObjects('drop:' + JSON.stringify([e.clientX,e.clientY]),files)
        },true)
    }
    const history = await request('history')
    const png = async (op,blob) => {
        const reader = new FileReader()
        const encoded = await new Promise((resolve,reject) => {
            reader.onload = () => resolve(reader.result.split(',')[1])
            reader.onerror = reject
            reader.readAsDataURL(blob)
        })
        return request(op,encoded)
    }
    window.pixelDesktop = Object.freeze({
        windowControls: edge ? null : {
            minimize: () => request('minimize'),
            toggleMaximize: () => request('maximize'),
            close: () => request('close'),
            onMaximized: fn => { maximize = fn }
        },
        history: () => history,
        save: raw => request('save',raw),
        pick: () => request('pick'),
        pasteImage: edge ? null : async () => {
            const encoded = await request('paste')
            if (!encoded) return null
            const bytes = atob(encoded)
            const data = new Uint8Array(bytes.length)
            for (let i=0; i<bytes.length; ++i) data[i] = bytes.charCodeAt(i)
            return new File([data], 'clipboard')
        },
        onDrop: fn => { drop = fn },
        setIcon: png => { if (edge) request('icon',png.split(',')[1]) },
        stat: path => request('stat',path),
        watch(path,notify) {
            const key = ++sequence
            watches.set(key,notify)
            // The metadata poller stays active if notifications are unavailable.
            request('watch',path,key).catch(()=>watches.delete(key))
            return () => {
                watches.delete(key)
                request('unwatch',key)
            }
        },
        async read(path,stamp,size) {
            const bytes = new Uint8Array(size)
            for (let offset=0; offset<size;) {
                const data = atob(await request('read',path,stamp,size,offset))
                if (!data.length) throw Error('Image is still being written.')
                for (let i=0; i<data.length; ++i) bytes[offset++] = data.charCodeAt(i)
            }
            return bytes
        },
        exportPng: blob => png('export',blob),
        copyPng: edge ? null : blob => png('copy',blob),
        copyText: edge ? null : text => request('text',text)
    })
    start()
    request('ready')
}
