import {initializeApp,deleteApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged,createUserWithEmailAndPassword,setPersistence,inMemoryPersistence,updatePassword} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {getFirestore,doc,getDoc,collection,onSnapshot,runTransaction} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import {firebaseConfig} from './firebase-config.js';
if (!firebaseConfig.apiKey || /^(YOUR_|PASTE_)/.test(firebaseConfig.apiKey)) { document.getElementById('status').textContent='Portal setup pending. Please contact the organising committee.'; throw new Error('Firebase configuration required'); }
const app=initializeApp(firebaseConfig), auth=getAuth(app), db=getFirestore(app);
const $=id=>document.getElementById(id), status=s=>$('status').textContent=s;
let stop=()=>{}, generation=0, records=[];
function clear(){stop();stop=()=>{};records=[];for(const id of ['login','college','admin','logout']) $(id).hidden=true;for(const id of ['collegeName','cc','rank','rows','selection']) $(id).textContent='';}
$('loginForm').onsubmit=async e=>{e.preventDefault();status('Signing in…');try{const id=$('uid').value.trim().toLowerCase();await signInWithEmailAndPassword(auth,id.includes('@')?id:id+'@chakrawyuha.example',$('password').value);$('password').value='';}catch{status('Login failed. Check your User ID and password.');}};
$('logout').onclick=()=>signOut(auth);
function ranked(items){return [...items].sort((a,b)=>b.points-a.points).map((c,i,a)=>({...c,rank:a.findIndex(x=>x.points===c.points)+1}));}
onAuthStateChanged(auth,async user=>{const g=++generation;clear();status('');if(!user){$('login').hidden=false;return;}$('logout').hidden=false;try{const admin=await getDoc(doc(db,'admins',user.uid));if(g!==generation)return;if(admin.exists()){$('admin').hidden=false;stop=onSnapshot(collection(db,'privateColleges'),snap=>{if(g!==generation)return;records=snap.docs.map(d=>({id:d.id,...d.data()}));const old=$('selection').value;$('rows').replaceChildren();$('selection').replaceChildren();for(const c of ranked(records)){const tr=document.createElement('tr');for(const v of [c.rank,c.name,c.ccCode,c.points]){const td=document.createElement('td');td.textContent=v;tr.append(td);}$('rows').append(tr);const opt=document.createElement('option');opt.value=c.id;opt.textContent=c.name;$('selection').append(opt);}if(records.some(c=>c.id===old))$('selection').value=old;},()=>status('Unable to load admin records.'));}else{$('college').hidden=false;stop=onSnapshot(doc(db,'collegeRanks',user.uid),snap=>{if(g!==generation)return;if(!snap.exists()){status('Your college account has not been configured.');return;}const c=snap.data();$('collegeName').textContent=c.name;$('cc').textContent='CC Code: '+c.ccCode;$('rank').textContent='#'+c.rank;},()=>status('Unable to load your rank.'));}}catch{status('Unable to verify access.');}});
$('updateForm').onsubmit=async e=>{e.preventDefault();const id=$('selection').value,delta=Number($('points').value),button=e.target.querySelector('button');if(!id||!Number.isSafeInteger(delta)||delta===0)return;button.disabled=true;try{await runTransaction(db,async tx=>{const lock=doc(db,'control','ranking');const roster=await tx.get(lock);if(!roster.exists())throw Error('Missing ranking roster');const ids=roster.data().uids;if(!Array.isArray(ids)||ids.length>240||!ids.includes(id))throw Error('Invalid roster (maximum 240 colleges)');const docs=await Promise.all(ids.map(uid=>tx.get(doc(db,'privateColleges',uid))));const list=docs.map(d=>{if(!d.exists())throw Error('Missing college record');return {id:d.id,...d.data()};});const target=list.find(c=>c.id===id);target.points+=delta;if(!Number.isSafeInteger(target.points)||target.points<0)throw Error('Invalid resulting points');tx.update(doc(db,'privateColleges',id),{points:target.points});for(const c of ranked(list))tx.set(doc(db,'collegeRanks',c.id),{name:c.name,ccCode:c.ccCode,rank:c.rank});tx.update(lock,{version:(roster.data().version||0)+1});});status('Points and ranks updated.');$('points').value='';}catch(e){status('Update failed: '+e.message);}finally{button.disabled=false;}};

function parseCSV(s){let rows=[],row=[],v='',q=false;for(let i=0;i<s.length;i++){let c=s[i];if(c==='"'){if(q&&s[i+1]==='"'){v+='"';i++;}else q=!q;}else if(!q&&c===','){row.push(v);v='';}else if(!q&&(c==='\n'||c==='\r')){if(c==='\r'&&s[i+1]==='\n')i++;row.push(v);if(row.some(Boolean))rows.push(row);row=[];v='';}else v+=c;}if(q)throw Error('Invalid CSV');row.push(v);if(row.some(Boolean))rows.push(row);return rows;}
$('importForm').onsubmit=async e=>{
 e.preventDefault();const btn=e.target.querySelector('button'),log=$('importLog');btn.disabled=true;log.textContent='';
 let secondary;
 try{
 const user=auth.currentUser;if(!user||!(await getDoc(doc(db,'admins',user.uid))).exists())throw Error('Admin only');
 const rows=parseCSV((await $('importFile').files[0].text()).replace(/^\uFEFF/,''));
 if(rows.shift().join(',')!=='name,ccCode,password')throw Error('Wrong CSV headers');
 if(!rows.length||rows.length>240||rows.some(r=>r.length!==3||!r[0].trim()||!/^[A-Z0-9._+-]+$/i.test(r[1])||r[2].length<12)||new Set(rows.map(r=>r[1].toLowerCase())).size!==rows.length)throw Error('Invalid college rows');
 secondary=initializeApp(firebaseConfig,'college-import-'+Date.now());const sa=getAuth(secondary);await setPersistence(sa,inMemoryPersistence);
 for(const [name,ccCode,password] of rows){
 if(auth.currentUser?.uid!==user.uid)throw Error('Admin session ended');
 const email=ccCode.toLowerCase()+'@chakrawyuha.example';let cred;
 try{cred=await createUserWithEmailAndPassword(sa,email,password);}catch(err){if(err.code!=='auth/email-already-in-use')throw err;cred=await signInWithEmailAndPassword(sa,email,password);}
 const uid=cred.user.uid;await signOut(sa);
 await runTransaction(db,async tx=>{
 const lock=doc(db,'control','ranking'),roster=await tx.get(lock),ids=roster.exists()?roster.data().uids:[];
 if(!Array.isArray(ids)||ids.length>240)throw Error('Invalid roster');
 const target=doc(db,'privateColleges',uid),existing=await tx.get(target);
 if(ids.includes(uid)&&existing.exists()){if(existing.data().ccCode!==ccCode)throw Error('Existing account mismatch');return;}
 if(existing.exists()||ids.includes(uid)||ids.length>=240)throw Error('Roster conflict or limit');
 const docs=await Promise.all(ids.map(id=>tx.get(doc(db,'privateColleges',id))));
 if(docs.some(d=>!d.exists()))throw Error('Missing existing college');
 const list=docs.map(d=>({id:d.id,...d.data()}));list.push({id:uid,name,ccCode,points:0});
 tx.set(target,{name,ccCode,points:0});
 for(const c of ranked(list))tx.set(doc(db,'collegeRanks',c.id),{name:c.name,ccCode:c.ccCode,rank:c.rank});
 tx.set(lock,{uids:[...ids,uid],version:(roster.exists()?roster.data().version||0:0)+1});
 });
 log.textContent+='Imported '+ccCode+'\n';
 }
 log.textContent+='Import complete.';
 }catch(err){log.textContent+='Stopped: '+(err.code||err.message)+'. Retry the same CSV after resolving the error; existing records are preserved.';}
 finally{if(secondary)await deleteApp(secondary);btn.disabled=false;}
};

$('activateForm').onsubmit=async e=>{
 e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;
 let app2;
 try{
 const id=$('activateId').value.trim().toLowerCase(), code=$('activationCode').value, pass=$('newPassword').value;
 if(!/^[a-z0-9._+-]+$/.test(id)||pass.length<12||pass===code||pass!==$('confirmPassword').value)throw Error('Use matching passwords of at least 12 characters, different from the activation code.');
 app2=initializeApp(firebaseConfig,'activation-'+Date.now());const a=getAuth(app2);await setPersistence(a,inMemoryPersistence);
 const cred=await signInWithEmailAndPassword(a,id+'@chakrawyuha.example',code);
 await updatePassword(cred.user,pass);
 await signOut(a);
 e.target.reset();status('Password set successfully. Sign in using your CC code and new password.');
 }catch(err){status('Activation failed: '+(err.code||err.message));}
 finally{if(app2)await deleteApp(app2);b.disabled=false;}
};
