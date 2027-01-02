'use strict';
const {onRequest} = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const {decisions} = require('./calculations');
const verdict = require('./verdict');
admin.initializeApp();
exports.stennisfyRules = onRequest({
  region:'us-central1', maxInstances:4, timeoutSeconds:20,
  cors:['https://app.stennisfy.com','https://stennisfy.com'],
},async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if (req.method !== 'POST') return res.status(405).end();
  if (!req.is('application/json') || req.rawBody?.length > 600000) return res.status(400).end();
  const token = /^Bearer (.+)$/.exec(req.get('authorization')||'')?.[1];
  const user = token && await admin.auth().verifyIdToken(token).catch(()=>null);
  if(!user) return res.status(401).end();
  const profile = await admin.firestore().collection('users').doc(user.uid).get();
  try {
    const result = decisions(profile.data()||{},req.body,Date.now(),verdict);
    return result ? res.json(result) : res.status(403).end();
  } catch (_) { return res.status(400).end(); }
});
