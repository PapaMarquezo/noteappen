// The parts of the Firebase library the app uses, packed into one file (Apache 2.0).
import {initializeApp} from 'firebase/app';
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,collection,doc,setDoc,deleteDoc,getDocFromServer,onSnapshot} from 'firebase/firestore';
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged} from 'firebase/auth';
window.firebaseKit={initializeApp,initializeFirestore,persistentLocalCache,persistentMultipleTabManager,collection,doc,setDoc,deleteDoc,getDocFromServer,onSnapshot,
  getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged};
