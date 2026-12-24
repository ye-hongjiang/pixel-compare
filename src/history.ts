import {desktop} from './desktop'
const store='pixel-compare.sessions.v1'
export const defaults={mode:'Tol',tol:0,blend:50,gray:true,zoom:100,fit:true,cx:.5,cy:.5,split:.5,row:.5,flips:[0,0],pin:null as number[]|null}
type Entry=typeof defaults & {name:string,refs:({name:string,key?:string,path?:string}|null)[],locked:boolean}
type Tab=typeof defaults & {
    name?:string,refs?:Entry['refs'],entry?:Entry,
    images:({name:string,key:string,handle?:{path?:string}}|null)[]
}
const recentLimit=50
function references(tab:Tab):Entry['refs']{
    return tab.images.map((im,i)=>{
        if(!im)return tab.refs?.[i]??null
        if(!desktop)return {name:im.name,key:im.key}
        const path=im.handle?.path
        return path?{name:im.name,path}:{name:im.name,key:'clipboard:'}
    })
}
function pairKey(refs:Entry['refs']){
    return JSON.stringify(refs.map(im=>im?.path||im?.key||im?.name||null))
}
function snapshot(tab:Tab):Entry{
    const settings=Object.fromEntries(Object.keys(defaults).map(key=>[key,structuredClone(tab[key])]))
    return {...settings,refs:references(tab),name:'',locked:false} as Entry
}
function parse(data:any):Entry|null {
    if(!Array.isArray(data?.refs)||data.refs.length!==2)return null
    const refs=data.refs.map((v:any)=>typeof v?.name==='string'?{name:v.name,key:typeof v.key==='string'?v.key:'',
        path:desktop&&typeof v.path==='string'?v.path:undefined}:null)
    if(!refs.some(Boolean)||refs.some((r:any)=>r?.key.startsWith('demo:')))return null
    const num=(key:keyof typeof defaults,min:number,max:number,integer=false)=>{
        const v=data[key]
        return Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v))?v:defaults[key]
    }
    const pair=(v:unknown,max:number)=>Array.isArray(v)&&v.length===2&&v.every(i=>Number.isInteger(i)&&i>=0&&i<=max)
    return {refs,name:typeof data.name==='string'?data.name:'',locked:!!data.locked,
        mode:['Tol','Blend','Range'].includes(data.mode)?data.mode:'Tol',
        gray:data.gray!==false,fit:data.fit!==false,tol:num('tol',0,255,true),blend:num('blend',0,100,true),
        zoom:num('zoom',1,2000,true),cx:num('cx',0,3840),cy:num('cy',0,3840),
        split:num('split',.22,.78),row:num('row',.22,.78),
        flips:pair(data.flips,3)?data.flips:[0,0],pin:pair(data.pin,3839)?data.pin:null}
}
export function historyStore(warn:(message:string)=>void){
    let saved:Entry[]=[],recent:Entry[]=[],autoReload=true
    try{
        const raw=desktop?desktop.history():localStorage.getItem(store)??localStorage.getItem('pixel-compare.review.v1')
        const data=JSON.parse(raw??'{}')
        autoReload=data?.autoReload!==false
        for(const [name,list] of [['recent',recent],['saved',saved]] as const){
            if(Array.isArray(data?.[name]))for(const raw of data[name]){
                const entry=parse(raw)
                if(entry)list.push(entry)
                if(name==='recent'&&list.length===recentLimit)break
            }
        }
    }catch{warn('Session history could not be read.')}
    const records={saved,recent,autoReload}
    function persist(){
        try{
            const raw=JSON.stringify(records)
            if(desktop){
                desktop.save(raw).catch(()=>warn('Session changes are available only in this window.'))
            }else localStorage.setItem(store,raw)
        }
        catch{warn('Session changes are available only in this window.')}
    }
    // A recent entry is a snapshot. Replacing it never changes a second tab's identity.
    let revision=0
    const timers=new Map<Tab,number>()
    function cancel(tab:Tab){
        clearTimeout(timers.get(tab))
        timers.delete(tab)
    }
    function remember(tab:Tab,passive=false){
        cancel(tab)
        if(!tab.images.every(Boolean))return
        const previous=tab.entry
        const saved=records.saved.includes(previous)
        if(passive&&!saved&&!records.recent.includes(previous))return
        const entry=snapshot(tab)
        if(saved&&!previous.locked){
            Object.assign(previous,entry,{name:previous.name})
        }else{
            const key=pairKey(entry.refs)
            // A sibling tab can have written a newer snapshot of the same pair.
            const replaced=previous&&!saved?pairKey(previous.refs):key
            const rest=records.recent.filter(r=>{
                const existing=pairKey(r.refs)
                return existing!==replaced&&existing!==key
            })
            records.recent=[entry,...rest].slice(0,recentLimit)
            tab.entry=entry
        }
        persist()
    }
    function queue(tab:Tab){
        if(!tab?.images.every(Boolean))return
        cancel(tab)
        timers.set(tab,window.setTimeout(()=>remember(tab),180))
    }
    function flush(tab:Tab){
        if(timers.has(tab))remember(tab)
    }
    function beginLoad(tab:Tab,kind:'open'|'restore'|'reload'){
        const started=revision
        return (replace:()=>void)=>{
            flush(tab)
            const before=pairKey(references(tab))
            replace()
            if(kind==='open'&&pairKey(references(tab))!==before){
                tab.entry=undefined
                tab.name=''
            }
            if(started===revision)remember(tab,kind!=='open')
        }
    }
    function reopen(entry:Entry,tabs:Tab[]){
        const key=pairKey(entry.refs)
        const match=tabs.find(t=>t.entry===entry&&pairKey(references(t))===key)
        if(records.recent.includes(entry)){
            records.recent=[entry,...records.recent.filter(r=>r!==entry)]
            persist()
        }
        return match
    }
    function remove(entry?:Entry){
        if(!entry)revision++
        for(const tab of timers.keys())if(!entry||tab.entry===entry)cancel(tab)
        if(entry)records.saved=records.saved.filter(r=>r!==entry)
        records.recent=entry?records.recent.filter(r=>r!==entry):[]
        persist()
    }
    return {records,persist,remember,queue,flush,beginLoad,reopen,remove}
}
