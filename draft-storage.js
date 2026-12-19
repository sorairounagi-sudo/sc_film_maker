/* Browser-local drafts. List rows are stored separately from binary project assets. */
((root) => {
  const VERSION=1, PROJECTS="drafts", INDEX="draft-list";
  const draftKey=id=>"draft:"+id;
  let opening;
  function open() {
    if(!root.indexedDB)return Promise.reject(new Error("このブラウザでは一時保存を利用できません。"));
    if(!opening)opening=new Promise((resolve,reject)=>{
      const request=root.indexedDB.open("scratch-animation-studio",2);
      let blocked=false;
      request.onupgradeneeded=event=>{
        const db=request.result;
        const projects=event.oldVersion===0 ? db.createObjectStore(PROJECTS) : request.transaction.objectStore(PROJECTS);
        const index=db.createObjectStore(INDEX,{keyPath:"id"});
        if(event.oldVersion!==1)return;
        const original=projects.get("project");
        original.onsuccess=()=>{
          const record=original.result;
          if(!record?.project)return;
          const summary=projects.get("summary");
          summary.onsuccess=()=>{
            index.put({id:"legacy",title:summary.result?.title??record.project.title,
              savedAt:summary.result?.savedAt??Date.now()});
            projects.put(record,draftKey("legacy"));
            projects.delete("project");projects.delete("summary");
          };
        };
      };
      request.onsuccess=()=>{
        const db=request.result;
        if(blocked){db.close();return;}
        db.onversionchange=()=>{db.close();opening=null;};
        resolve(db);
      };
      request.onblocked=()=>{
        blocked=true;
        reject(new Error("別のタブで開いているツールを閉じ、もう一度一覧を開いてください。"));
      };
      request.onerror=()=>reject(request.error);
    }).catch(error=>{opening=null;throw error;});
    return opening;
  }
  async function request(table,create) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const job=create(db.transaction(table,"readonly").objectStore(table));
      job.onsuccess=()=>resolve(job.result);
      job.onerror=()=>reject(job.error);
    });
  }
  async function write(change) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction([PROJECTS,INDEX],"readwrite");
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error||new Error("一時保存の処理を完了できませんでした。"));
      change(tx.objectStore(PROJECTS),tx.objectStore(INDEX));
    });
  }
  async function list() {
    const rows=await request(INDEX,index=>index.getAll());
    return rows.sort((a,b)=>b.savedAt-a.savedAt||a.id.localeCompare(b.id));
  }
  async function load(id) {
    const record=await request(PROJECTS,table=>table.get(draftKey(id)));
    if(!record)throw new Error("この一時保存は見つかりません。");
    if(record.version!==VERSION)throw new Error("この一時保存の形式には対応していません。");
    return record.project;
  }
  async function save(project,id) {
    const key=id??Array.from(root.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");
    const row={id:key,title:project.title,savedAt:Date.now()};
    await write((projects,index)=>{
      projects.put({version:VERSION,project},draftKey(key));
      index.put(row);
    });
    return row;
  }
  async function remove(id) {
    await write((projects,index)=>{projects.delete(draftKey(id));index.delete(id);});
  }
  root.AnimationDraft={list,load,save,remove};
})(globalThis);
