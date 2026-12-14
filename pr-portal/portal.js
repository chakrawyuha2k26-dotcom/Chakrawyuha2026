
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';

import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';

import {
  getFirestore,
  doc,
  getDoc,
  collection,
  onSnapshot,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

import { firebaseConfig } from './firebase-config.js';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);
const status = msg => $('status').textContent = msg;
const normalize = code => code.trim().toLowerCase();
const domain = '@chakrawyuha.example';
const adminMode = document.body.dataset.mode === 'admin';
const validCode = code => /^[a-z0-9._+-]+$/.test(code);

let stop = () => {};
let generation = 0;

function ranked(items) {
  const sorted = [...items].sort((a,b) => b.points - a.points || String(a.ccCode).localeCompare(String(b.ccCode), 'en', {numeric:true}) || String(a.id).localeCompare(String(b.id)));
  return sorted.map((c, i) => ({
    ...c,
    rank: c.points === 0 ? 0 : sorted.findIndex(x => x.points === c.points) + 1
  }));
}

function clear() {
  stop();
  stop = () => {};
  for (const id of ['login','college','admin','logout']) {
    $(id).hidden = true;
  }
  for (const id of ['collegeName','cc','rank','rows','selection']) {
    $(id).textContent = '';
  }
}

$('loginForm').onsubmit = async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;
  status('Signing in...');

  try {
    const id = normalize($('uid').value);
    if (adminMode ? !id.includes('@') : !validCode(id)) throw Error('Invalid login ID');
    const email = adminMode ? id : id + domain;

    await signInWithEmailAndPassword(
      auth, email, $('password').value
    );

    e.target.reset();
  } catch (err) {
    status('Login failed. Check your User ID and password.');
  } finally {
    button.disabled = false;
  }
};

$('activateForm').onsubmit = async e => {
  e.preventDefault();
  const button = e.target.querySelector('button');
  button.disabled = true;

  try {
    if (adminMode) throw Error('Registration is only available on the college portal.');
    const code = normalize($('activateId').value);
    const password = $('newPassword').value;
    const confirm = $('confirmPassword').value;

    if (!validCode(code)) {
      throw Error('Invalid CC Code.');
    }

    if (password.length < 8) {
      throw Error('Password must contain at least 8 characters.');
    }

    if (password !== confirm) {
      throw Error('Passwords do not match.');
    }

    status('Checking CC Code...');

    const approved = await getDoc(
      doc(db, 'registrationCodes', code)
    );

    if (!approved.exists()) {
      throw Error('CC Code not registered. Contact PR Committee.');
    }

    await createUserWithEmailAndPassword(
      auth, code + domain, password
    );

    e.target.reset();

  } catch (err) {
    if (err.code === 'auth/email-already-in-use') {
      status('Account already exists. Please login.');
    } else {
      status('Registration failed: ' + err.message);
    }
  } finally {
    button.disabled = false;
  }
};

$('logout').onclick = () => signOut(auth);

onAuthStateChanged(auth, async user => {
  const g = ++generation;
  clear();
  status('');

  if (!user) {
    $('login').hidden = false;
    return;
  }

  $('logout').hidden = false;

  try {
    const admin = await getDoc(
      doc(db, 'admins', user.uid)
    );

    if (g !== generation) return;

    if (admin.exists() !== adminMode) {
      status(adminMode ? 'Admin access required. Please logout.' : 'Please logout and use your college CC Code.');
      return;
    }
    if (admin.exists()) {
      $('admin').hidden = false;

      stop = onSnapshot(
        collection(db, 'privateColleges'),
        snap => {
          if (g !== generation) return;

          const records = snap.docs.map(d => ({
            id: d.id,
            ...d.data()
          }));

          const old = $('selection').value;
          $('rows').replaceChildren();
          $('selection').replaceChildren();

          for (const c of ranked(records)) {
            const tr = document.createElement('tr');

            for (const value of [
              c.rank, c.name, c.ccCode, c.points
            ]) {
              const td = document.createElement('td');
              td.textContent = value;
              tr.append(td);
            }

            $('rows').append(tr);

            const option = document.createElement('option');
            option.value = c.id;
            option.textContent = c.name + ' (' + c.ccCode + ')';
            $('selection').append(option);
          }

          if (records.some(c => c.id === old)) {
            $('selection').value = old;
          }
        },
        () => status('Unable to load admin records.')
      );

    } else {
      const email = user.email || '';

      if (!email.endsWith(domain)) {
        status('Unauthorised account.');
        return;
      }

      const code = email.slice(0, -domain.length);

      $('college').hidden = false;

      stop = onSnapshot(
        doc(db, 'collegeRanks', code),
        snap => {
          if (g !== generation) return;

          if (!snap.exists()) {
            status('College account not configured.');
            return;
          }

          const c = snap.data();

          $('collegeName').textContent = c.name;
          $('cc').textContent = 'CC Code: ' + c.ccCode;
          $('rank').textContent = '#' + c.rank;
          status('');
        },
        () => status('Unable to load your rank.')
      );
    }

  } catch (err) {
    status('Unable to verify access.');
  }
});

$('updateForm').onsubmit = async e => {
  e.preventDefault();

  const id = $('selection').value;
  const delta = Number($('points').value);
  const button = e.target.querySelector('button');

  if (!id || !Number.isSafeInteger(delta) || $('points').value.trim() === '') {
    status('Enter valid points.');
    return;
  }

  button.disabled = true;

  try {
    await runTransaction(db, async tx => {
      const lock = doc(db, 'control', 'ranking');
      const roster = await tx.get(lock);

      if (!roster.exists()) {
        throw Error('Import college roster first.');
      }

      const ids = roster.data().uids;

      if (!Array.isArray(ids) || ids.length > 150 || !ids.includes(id)) {
        throw Error('Invalid roster.');
      }

      const docs = await Promise.all(
        ids.map(code => tx.get(doc(db, 'privateColleges', code)))
      );

      const list = docs.map(d => {
        if (!d.exists()) throw Error('Missing college record.');
        return { id: d.id, ...d.data() };
      });

      const target = list.find(c => c.id === id);
      target.points += delta;

      if (!Number.isSafeInteger(target.points) || target.points < 0) {
        throw Error('Invalid resulting points.');
      }

      tx.update(doc(db, 'privateColleges', id), {
        points: target.points
      });

      for (const c of ranked(list)) {
        tx.set(doc(db, 'collegeRanks', c.id), {
          name: c.name,
          ccCode: c.ccCode,
          rank: c.rank
        });
      }

      tx.update(lock, {
        version: (roster.data().version || 0) + 1
      });
    });

    $('points').value = '';
    status('Points and ranks updated successfully.');

  } catch (err) {
    status('Update failed: ' + err.message);
  } finally {
    button.disabled = false;
  }
};

function parseCSV(s) {
  let rows = [], row = [], v = '', q = false;

  for (let i = 0; i < s.length; i++) {
    const c = s[i];

    if (c === '"') {
      if (q && s[i+1] === '"') {
        v += '"';
        i++;
      } else {
        q = !q;
      }
    } else if (!q && c === ',') {
      row.push(v);
      v = '';
    } else if (!q && (c === '\n' || c === '\r')) {
      if (c === '\r' && s[i+1] === '\n') i++;
      row.push(v);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      v = '';
    } else {
      v += c;
    }
  }

  if (q) throw Error('Invalid CSV.');

  row.push(v);
  if (row.some(Boolean)) rows.push(row);

  return rows;
}

$('importForm').onsubmit = async e => {
  e.preventDefault();

  const button = e.target.querySelector('button');
  const log = $('importLog');

  button.disabled = true;
  log.textContent = 'Importing colleges...';

  try {
    const user = auth.currentUser;

    if (!user || !(await getDoc(doc(db, 'admins', user.uid))).exists()) {
      throw Error('Admin only.');
    }

    const file = $('importFile').files[0];
    const rows = parseCSV(
      (await file.text()).replace(/^\uFEFF/, '')
    );

    const headers = rows.shift().map(x => x.trim());

    if (headers.join(',') !== 'name,ccCode') {
      throw Error('CSV headers must be name,ccCode');
    }

    const incoming = rows.map(r => {
      if (r.length !== 2) throw Error('Invalid CSV row.');

      const name = r[0].trim();
      const ccCode = r[1].trim();
      const id = normalize(ccCode);

      if (!name || !validCode(id)) {
        throw Error('Invalid college name or CC Code.');
      }

      return { id, name, ccCode };
    });

    if (
      !incoming.length ||
      incoming.length > 150 ||
      new Set(incoming.map(c => c.id)).size !== incoming.length
    ) {
      throw Error('Empty roster, duplicate CC Codes or roster too large.');
    }

    await runTransaction(db, async tx => {
      const lock = doc(db, 'control', 'ranking');
      const roster = await tx.get(lock);
      const oldIds = roster.exists() ? roster.data().uids : [];

      if (!Array.isArray(oldIds)) {
        throw Error('Invalid existing roster.');
      }

      const ids = [...new Set([
        ...oldIds,
        ...incoming.map(c => c.id)
      ])];

      if (ids.length > 150) {
        throw Error('Maximum 150 colleges.');
      }

      const docs = await Promise.all(
        ids.map(id => tx.get(doc(db, 'privateColleges', id)))
      );

      const list = ids.map((id, i) => {
        const old = docs[i].exists() ? docs[i].data() : null;
        const fresh = incoming.find(c => c.id === id);

        if (!old && !fresh) {
          throw Error('Missing existing college.');
        }

        return {
          id,
          name: fresh ? fresh.name : old.name,
          ccCode: fresh ? fresh.ccCode : old.ccCode,
          points: old ? old.points : 0
        };
      });

      for (const c of ranked(list)) {
        tx.set(doc(db, 'privateColleges', c.id), {
          name: c.name,
          ccCode: c.ccCode,
          points: c.points
        });

        tx.set(doc(db, 'collegeRanks', c.id), {
          name: c.name,
          ccCode: c.ccCode,
          rank: c.rank
        });

        tx.set(doc(db, 'registrationCodes', c.id), {
          enabled: true
        });
      }

      tx.set(lock, {
        uids: ids,
        version: roster.exists()
          ? (roster.data().version || 0) + 1
          : 1
      });
    });

    log.textContent = incoming.length + ' colleges imported successfully.';

  } catch (err) {
    log.textContent = 'Import failed: ' + err.message;
  } finally {
    button.disabled = false;
  }
};

for (const field of document.querySelectorAll('input[type="password"]')) {
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Show password';
  toggle.setAttribute('aria-controls', field.id);
  toggle.setAttribute('aria-pressed', 'false');
  toggle.style.cssText = 'width:auto;min-height:32px;padding:4px 10px;margin:5px 0 8px auto;display:block;background:transparent;color:#e8c47c;border:1px solid #9b7945;font-size:12px;';
  field.insertAdjacentElement('afterend', toggle);
  toggle.addEventListener('click', () => {
    const show = field.type === 'password';
    field.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide password' : 'Show password';
    toggle.setAttribute('aria-pressed', String(show));
  });
  field.form?.addEventListener('reset', () => {
    field.type = 'password';
    toggle.textContent = 'Show password';
    toggle.setAttribute('aria-pressed', 'false');
  });
}
