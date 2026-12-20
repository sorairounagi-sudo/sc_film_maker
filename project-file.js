/* Portable project files use the same snapshot as browser drafts. */
((root)=>{
  const format="scratch-film-maker-project";
  function encode(bytes) {
    let text="";
    for(let i=0;i<bytes.length;i+=16384) text+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return btoa(text);
  }
  const decode=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
  async function pack(snapshot) {
    const backdrops=await Promise.all(snapshot.backdrops.map(async ({id,name,file})=>({
      id,name,file:{name:file.name,type:file.type,data:encode(new Uint8Array(await file.arrayBuffer()))}
    })));
    return new Blob([JSON.stringify({format,version:1,project:{...snapshot,backdrops}},(_key,value)=>{
      if(value instanceof Uint8Array) return {binary:"bytes",data:encode(value)};
      if(value instanceof Float32Array) return {binary:"samples",data:encode(new Uint8Array(value.buffer,value.byteOffset,value.byteLength))};
      return value;
    })],{type:"application/json"});
  }
  async function unpack(file) {
    const record=JSON.parse(await file.text(),(_key,value)=>{
      if(value?.binary==="bytes") return decode(value.data);
      if(value?.binary==="samples") return new Float32Array(decode(value.data).buffer);
      return value;
    });
    if(record?.format!==format||record.version!==1||!Array.isArray(record.project?.backdrops)){
      throw new Error("スクラッチフィルムメーカーの編集ファイルを選んでください。");
    }
    const project=record.project;
    project.backdrops=project.backdrops.map(({id,name,file})=>({
      id,name,file:new File([decode(file.data)],file.name,{type:file.type})
    }));
    return project;
  }
  root.AnimationProjectFile={pack,unpack};
})(globalThis);
