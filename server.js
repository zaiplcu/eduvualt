require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const { v4: uuidv4 } = require('uuid');
const nodemailer = require('nodemailer');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

// Ensure upload directories exist
['uploads/schools', 'uploads/past-questions', 'uploads/logos', 'uploads/cvs', 'uploads/teacher-materials', 'uploads/teacher-videos', 'uploads/teacher-avatars', 'products'].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// ─── MULTER SETUP ─────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const isImg = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    const isCv = req.path.includes('/apply');
    const isTeacher = req.path.includes('/teacher/');
    let dest = 'uploads/past-questions';
    if (isImg && req.path.includes('/teacher/')) dest = 'uploads/teacher-avatars';
    else if (isImg) dest = 'uploads/logos';
    else if (isCv) dest = 'uploads/cvs';
    else if (isTeacher && isVideo) dest = 'uploads/teacher-videos';
    else if (isTeacher) dest = 'uploads/teacher-materials';
    cb(null, dest);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (req, file, cb) => cb(null, true) // accept all formats
});

// ─── CONFIG ───────────────────────────────────────────────────────────────────
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'eduvault2025';
const JWT_SECRET = process.env.JWT_SECRET || 'eduvault_jwt_secret_2025';

// ─── IN-MEMORY STORES ─────────────────────────────────────────────────────────
const users = new Map();          // email → user object
const sessions = new Map();       // token → email
const schools = new Map();        // id → school object
const schoolPapers = new Map();   // id → paper object
const pendingOrders = new Map();
const completedOrders = new Map();

// ─── TEACHER STORES ───────────────────────────────────────────────────────────
const teachers = new Map();           // email → teacher object
const teacherSubmissions = new Map(); // id → submission (pending/approved/rejected)

// ─── SAMPLE PRODUCTS ─────────────────────────────────────────────────────────
const products = [
  { id:'prod_001', title:'WAEC Mathematics Past Questions (2015–2024)', category:'exam', subject:'Mathematics', exam:'WAEC', price:1500, currency:'NGN', description:'Complete 10-year compilation of WAEC Mathematics past questions with full marking schemes and step-by-step solutions.', file:'products/waec-maths-2015-2024.pdf', pages:312, rating:4.8, reviews:214, bestseller:true, tags:['WAEC','Mathematics','Past Questions'] },
  { id:'prod_002', title:'JAMB CBT English Language (2010–2024)', category:'exam', subject:'English Language', exam:'JAMB', price:1200, currency:'NGN', description:'Comprehensive JAMB English past questions with detailed answers. Covers comprehension, lexis, structure, and oral English.', file:'products/jamb-english-2010-2024.pdf', pages:280, rating:4.9, reviews:389, bestseller:true, tags:['JAMB','English','CBT'] },
  { id:'prod_003', title:'NECO Biology Past Questions & Answers (2012–2024)', category:'exam', subject:'Biology', exam:'NECO', price:1200, currency:'NGN', description:'Full NECO Biology past questions covering theory and objectives, with detailed answers and diagrams.', file:'products/neco-biology-2012-2024.pdf', pages:260, rating:4.7, reviews:156, bestseller:false, tags:['NECO','Biology','Past Questions'] },
  { id:'prod_004', title:'The Ultimate Study Guide for Nigerian Students', category:'ebook', price:2500, currency:'NGN', description:'A complete academic success blueprint — covering time management, exam strategy, note-taking methods, and mental wellness.', file:'products/ultimate-study-guide.pdf', pages:198, rating:4.9, reviews:512, bestseller:true, tags:['Study Skills','Ebook','Academic'] },
  { id:'prod_005', title:'JAMB Physics: 15-Year Solved Past Questions', category:'exam', subject:'Physics', exam:'JAMB', price:1500, currency:'NGN', description:'Every JAMB Physics question from 2009 to 2024, fully solved with diagrams and formulas.', file:'products/jamb-physics-2009-2024.pdf', pages:340, rating:4.8, reviews:298, bestseller:true, tags:['JAMB','Physics','Past Questions'] },
  { id:'prod_006', title:'How to Start a Business in Nigeria — Practical Handbook', category:'ebook', price:3500, currency:'NGN', description:'Step-by-step guide to registering, funding, and growing a business in Nigeria. Includes CAC registration, tax tips, and case studies.', file:'products/business-nigeria-handbook.pdf', pages:224, rating:4.6, reviews:134, bestseller:false, tags:['Business','Entrepreneurship','Nigeria'] },
  { id:'prod_007', title:'WAEC Chemistry: Questions & Solutions Bundle', category:'exam', subject:'Chemistry', exam:'WAEC', price:1500, currency:'NGN', description:'WAEC Chemistry practical and theory past questions (2013–2024) with model answers and chemical equations.', file:'products/waec-chemistry-bundle.pdf', pages:290, rating:4.7, reviews:178, bestseller:false, tags:['WAEC','Chemistry','Science'] },
  { id:'prod_008', title:'Coding for Beginners: Python in Nigerian Context', category:'ebook', price:4000, currency:'NGN', description:'Learn Python programming from scratch with real-world Nigerian examples.', file:'products/python-nigeria.pdf', pages:410, rating:4.9, reviews:621, bestseller:true, tags:['Python','Programming','Tech'] }
];

// ─── LIVE NOTICE STATE ────────────────────────────────────────────────────────
let noticeState = {
  enabled: true,
  messages: [
    '🔥 NEW: JAMB 2024 Complete CBT Practice Pack now available!',
    '📢 FREE delivery of download links — pay once, own forever!',
    '🎓 Over 5,200 students have scored higher with EduVault resources!',
    '⚡ Limited Time: Buy any 2 past questions and get 10% off — WhatsApp 08104037766',
    '📱 EduVault App coming soon to Google Play & App Store!'
  ],
  bgColor: '#1d4ed8', textColor: '#ffffff', speed: 40
};

// ─── MARKETPLACE STORE ────────────────────────────────────────────────────────
['uploads/marketplace'].forEach(dir => { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); });

const marketplaceItems = new Map();
const marketplaceOrders = new Map();
const marketplaceCategories = new Map();

// Seed categories
[
  { id:'cat_01', name:'Books & Study Materials', icon:'📚', slug:'books', active:true },
  { id:'cat_02', name:'Uniforms & School Wear', icon:'👕', slug:'uniforms', active:true },
  { id:'cat_03', name:'Stationery & Supplies', icon:'✏️', slug:'stationery', active:true },
  { id:'cat_04', name:'Electronics & Gadgets', icon:'💻', slug:'electronics', active:true },
  { id:'cat_05', name:'Tutoring Services', icon:'🎓', slug:'tutoring', active:true },
  { id:'cat_06', name:'Software & Apps', icon:'📱', slug:'software', active:true },
  { id:'cat_07', name:'Printing & Photocopying', icon:'🖨️', slug:'printing', active:true },
  { id:'cat_08', name:'Art & Craft Supplies', icon:'🎨', slug:'art', active:true },
  { id:'cat_09', name:'Sports & Physical Ed', icon:'⚽', slug:'sports', active:true },
  { id:'cat_10', name:'Health & Wellness', icon:'💊', slug:'health', active:true },
].forEach(c => marketplaceCategories.set(c.id, c));

// Seed sample items
[
  { id:'mkt_001', title:'Complete School Uniform Set — Primary', category:'cat_02', type:'physical', price:8500, description:'Full school uniform set: shirt (×2), trousers/skirt (×2), socks (×3 pairs). Available in all common school colours.', images:[], tags:['Uniform','Primary','School'], stock:50, rating:4.7, reviews:34, featured:true, active:true, seller:'EduVault Store', variants:[{name:'Size',options:['Age 3–5','Age 6–8','Age 9–11','Age 12+']}], deliveryDays:3, addedAt:new Date().toISOString() },
  { id:'mkt_002', title:'Geometry Set & Mathematical Instruments', category:'cat_03', type:'physical', price:2500, description:'Complete geometry set with compass, protractor, set squares, ruler, dividers and pencil. Ideal for JSS and SSS students.', images:[], tags:['Maths','Geometry','Stationery'], stock:200, rating:4.8, reviews:89, featured:true, active:true, seller:'EduVault Store', variants:[], deliveryDays:2, addedAt:new Date().toISOString() },
  { id:'mkt_003', title:'Refurbished School Laptop — Core i5', category:'cat_04', type:'physical', price:185000, description:'Tested and certified refurbished laptop. 8GB RAM, 256GB SSD, Windows 11. Perfect for JAMB CBT practice and school projects.', images:[], tags:['Laptop','Electronics','Education'], stock:15, rating:4.5, reviews:22, featured:true, active:true, seller:'EduVault Store', variants:[{name:'Storage',options:['256GB SSD','512GB SSD']}], deliveryDays:5, addedAt:new Date().toISOString() },
  { id:'mkt_004', title:'1-on-1 WAEC Maths Tutoring (10 Sessions)', category:'cat_05', type:'service', price:25000, description:'10 personalised WAEC Mathematics sessions (1 hr each) via Zoom or WhatsApp video. Tailored to your weak areas with past questions practice.', images:[], tags:['Tutoring','WAEC','Maths'], stock:999, rating:4.9, reviews:47, featured:true, active:true, seller:'EduVault Tutors', variants:[{name:'Mode',options:['Online (Zoom)','Online (WhatsApp)','In-person (Lagos only)']}], deliveryDays:0, addedAt:new Date().toISOString() },
  { id:'mkt_005', title:'A4 Exercise Books — 40 Leaves (Pack of 10)', category:'cat_03', type:'physical', price:3500, description:'Quality lined A4 exercise books, 40 leaves each. Pack of 10. Suitable for all secondary school subjects.', images:[], tags:['Books','Exercise','Stationery'], stock:500, rating:4.6, reviews:112, featured:false, active:true, seller:'EduVault Store', variants:[], deliveryDays:2, addedAt:new Date().toISOString() },
  { id:'mkt_006', title:'JAMB UTME CBT Practice Software (1 Year)', category:'cat_06', type:'digital', price:5000, description:'Offline JAMB CBT simulator with 10-year question bank. Works without internet. Auto-marks and shows answers. Windows & Android.', images:[], tags:['JAMB','CBT','Software'], stock:999, rating:4.8, reviews:218, featured:true, active:true, seller:'EduVault Tech', variants:[], deliveryDays:0, addedAt:new Date().toISOString() },
  { id:'mkt_007', title:'Document Printing & Binding Service', category:'cat_07', type:'service', price:500, description:'Print, spiral-bind, and deliver your documents. Min order: 10 pages. Turnaround: 24 hrs in Lagos. PDF upload required.', images:[], tags:['Printing','Binding','Service'], stock:999, rating:4.5, reviews:63, featured:false, active:true, seller:'EduVault Print', variants:[{name:'Binding',options:['No binding','Spiral binding','Hardcover']},{name:'Pages',options:['10–50 pages','51–100 pages','101–200 pages']}], deliveryDays:1, addedAt:new Date().toISOString() },
  { id:'mkt_008', title:'Calculator — Casio FX-991EX (Scientific)', category:'cat_03', type:'physical', price:12000, description:'Genuine Casio FX-991EX ClassWiz scientific calculator. Approved for WAEC, NECO and JAMB examinations.', images:[], tags:['Calculator','Casio','Maths'], stock:75, rating:4.9, reviews:156, featured:false, active:true, seller:'EduVault Store', variants:[], deliveryDays:3, addedAt:new Date().toISOString() },
].forEach(item => marketplaceItems.set(item.id, item));

// GET public marketplace items
app.get('/api/marketplace', (req, res) => {
  const { category, type, search, featured, sort } = req.query;
  let list = [...marketplaceItems.values()].filter(i => i.active);
  if (category && category !== 'all') list = list.filter(i => i.category === category);
  if (type && type !== 'all') list = list.filter(i => i.type === type);
  if (featured === '1') list = list.filter(i => i.featured);
  if (search) {
    const q = search.toLowerCase();
    list = list.filter(i => i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q) || (i.tags||[]).join(' ').toLowerCase().includes(q));
  }
  if (sort === 'price_asc') list.sort((a,b) => a.price - b.price);
  else if (sort === 'price_desc') list.sort((a,b) => b.price - a.price);
  else if (sort === 'rating') list.sort((a,b) => b.rating - a.rating);
  else list.sort((a,b) => (b.featured?1:0) - (a.featured?1:0));
  res.json({ items: list.map(({images,...i})=>({...i,image:i.images?.[0]||null})), total: list.length });
});

// GET marketplace categories
app.get('/api/marketplace/categories', (req, res) => {
  const cats = [...marketplaceCategories.values()].filter(c => c.active);
  const withCounts = cats.map(c => ({
    ...c, count: [...marketplaceItems.values()].filter(i => i.category === c.id && i.active).length
  }));
  res.json(withCounts);
});

// GET single item
app.get('/api/marketplace/:id', (req, res) => {
  const item = marketplaceItems.get(req.params.id);
  if (!item || !item.active) return res.status(404).json({ error: 'Item not found' });
  res.json(item);
});

// POST initialize marketplace payment
app.post('/api/marketplace/payment/initialize', async (req, res) => {
  const { itemId, email, name, quantity = 1, variant = {} } = req.body;
  const item = marketplaceItems.get(itemId);
  if (!item) return res.status(404).json({ error: 'Item not found' });
  if (item.stock > 0 && item.stock < quantity) return res.status(400).json({ error: 'Insufficient stock' });
  const amount = item.price * quantity;
  const ref = `MKT-${uuidv4().slice(0,10).toUpperCase()}`;
  const orderId = `ord_${uuidv4().slice(0,8)}`;
  marketplaceOrders.set(orderId, {
    id: orderId, ref, itemId, itemTitle: item.title, quantity, variant,
    amount, email, name, status: 'pending', type: item.type,
    createdAt: new Date().toISOString()
  });
  try {
    const r = await axios.post('https://api.paystack.co/transaction/initialize', {
      email, amount: amount * 100, reference: ref,
      callback_url: `${process.env.BASE_URL || 'http://localhost:3000'}/marketplace/callback`,
      metadata: { orderId, itemId, itemTitle: item.title, type: item.type }
    }, { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } });
    res.json({ authorizationUrl: r.data.data.authorization_url, reference: ref });
  } catch { res.status(500).json({ error: 'Payment initialization failed' }); }
});

// GET marketplace payment callback
app.get('/marketplace/callback', async (req, res) => {
  const { reference } = req.query;
  try {
    const r = await axios.get(`https://api.paystack.co/transaction/verify/${reference}`, {
      headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` }
    });
    if (r.data.data.status === 'success') {
      const order = [...marketplaceOrders.values()].find(o => o.ref === reference);
      if (order) {
        order.status = 'paid';
        order.paidAt = new Date().toISOString();
        marketplaceOrders.set(order.id, order);
        // Reduce stock for physical items
        const item = marketplaceItems.get(order.itemId);
        if (item && item.stock > 0) { item.stock = Math.max(0, item.stock - order.quantity); marketplaceItems.set(item.id, item); }
      }
      res.redirect(`/shop-success.html?ref=${reference}&order=${order?.id||''}&product=${encodeURIComponent(order?.itemTitle||'')}&type=${order?.type||'physical'}`);
    } else { res.redirect(`/?error=payment_failed`); }
  } catch { res.redirect(`/?error=payment_error`); }
});

// ── ADMIN MARKETPLACE ROUTES ──────────────────────────────────────────────────
app.get('/api/admin/marketplace', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ items: [...marketplaceItems.values()], categories: [...marketplaceCategories.values()], orders: [...marketplaceOrders.values()].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)) });
});

const uploadMarket = multer({ storage: multer.diskStorage({
  destination: (req,file,cb) => cb(null,'uploads/marketplace'),
  filename: (req,file,cb) => cb(null,`${uuidv4()}${path.extname(file.originalname)}`)
}), limits:{fileSize:20*1024*1024}, fileFilter:(req,file,cb)=>cb(null,true) });

app.post('/api/admin/marketplace/items', uploadMarket.array('images',8), (req,res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  const { title, category, type, price, description, tags, stock, seller, deliveryDays, featured, variants } = req.body;
  if (!title) return res.status(400).json({ error:'Title required' });
  const item = {
    id: `mkt_${uuidv4().slice(0,8)}`,
    title, category: category||'cat_03', type: type||'physical',
    price: parseInt(price)||0, description: description||'',
    tags: tags ? tags.split(',').map(t=>t.trim()) : [],
    stock: parseInt(stock)||0, rating:5.0, reviews:0,
    seller: seller||'EduVault Store', featured: featured==='true'||featured===true,
    deliveryDays: parseInt(deliveryDays)||3, active:true,
    images: (req.files||[]).map(f=>`/uploads/marketplace/${f.filename}`),
    variants: variants ? JSON.parse(variants) : [],
    addedAt: new Date().toISOString()
  };
  marketplaceItems.set(item.id, item);
  res.json({ success:true, item });
});

app.put('/api/admin/marketplace/items/:id', uploadMarket.array('images',8), (req,res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  const item = marketplaceItems.get(req.params.id);
  if (!item) return res.status(404).json({ error:'Not found' });
  const updates = {...req.body};
  if (updates.price) updates.price = parseInt(updates.price);
  if (updates.stock) updates.stock = parseInt(updates.stock);
  if (updates.deliveryDays) updates.deliveryDays = parseInt(updates.deliveryDays);
  if (updates.featured !== undefined) updates.featured = updates.featured==='true'||updates.featured===true;
  if (updates.active !== undefined) updates.active = updates.active==='true'||updates.active===true;
  if (updates.tags && typeof updates.tags === 'string') updates.tags = updates.tags.split(',').map(t=>t.trim());
  if (updates.variants && typeof updates.variants === 'string') updates.variants = JSON.parse(updates.variants);
  if (req.files?.length) updates.images = (req.files).map(f=>`/uploads/marketplace/${f.filename}`);
  marketplaceItems.set(item.id, {...item,...updates});
  res.json({ success:true, item: marketplaceItems.get(item.id) });
});

app.delete('/api/admin/marketplace/items/:id', (req,res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  marketplaceItems.delete(req.params.id);
  res.json({ success:true });
});

app.post('/api/admin/marketplace/categories', (req,res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  const { name, icon, slug } = req.body;
  const cat = { id:`cat_${uuidv4().slice(0,4)}`, name, icon:icon||'🏷', slug:slug||name.toLowerCase().replace(/\s+/g,'-'), active:true };
  marketplaceCategories.set(cat.id, cat);
  res.json({ success:true, category:cat });
});

app.patch('/api/admin/marketplace/orders/:id', (req,res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  const order = marketplaceOrders.get(req.params.id);
  if (!order) return res.status(404).json({ error:'Order not found' });
  const { status, trackingInfo } = req.body;
  if (status) order.status = status;
  if (trackingInfo) order.trackingInfo = trackingInfo;
  order.updatedAt = new Date().toISOString();
  marketplaceOrders.set(order.id, order);
  res.json({ success:true, order });
});

// ─── THEME SETTINGS ───────────────────────────────────────────────────────────
let themeSettings = {
  name:'Default Blue',
  primary900:'#0a1628',primary800:'#0f2044',primary700:'#1a3a6e',
  primary600:'#1d4ed8',primary500:'#2563eb',primary400:'#3b82f6',
  primary300:'#93c5fd',primary100:'#dbeafe',primary50:'#eff6ff',
  accent:'#db2777',accentLight:'#fdf2f8',
  pageBg:'#f8fafc',cardBg:'#ffffff',borderColor:'#e2e8f0',
  textPrimary:'#1e293b',textMuted:'#475569',textFaint:'#94a3b8',
  navBg:'#ffffff',navText:'#1e293b',
  heroFrom:'#0a1628',heroTo:'#1a3a6e',
  fontBody:'Inter',fontHeading:'Playfair Display',
  radiusScale:'1',customCSS:''
};

app.get('/api/theme', (req, res) => {
  res.setHeader('Cache-Control','public,max-age=60');
  res.json(themeSettings);
});

app.post('/api/admin/theme', (req, res) => {
  const { password, ...updates } = req.body;
  if (password !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  themeSettings = { ...themeSettings, ...updates };
  res.json({ success:true, theme:themeSettings });
});

app.get('/api/admin/theme', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  res.json(themeSettings);
});

app.post('/api/admin/theme/reset', (req, res) => {
  const { password } = req.body;
  if (password !== ADMIN_PASSWORD) return res.status(401).json({ error:'Unauthorized' });
  themeSettings = {name:'Default Blue',primary900:'#0a1628',primary800:'#0f2044',primary700:'#1a3a6e',primary600:'#1d4ed8',primary500:'#2563eb',primary400:'#3b82f6',primary300:'#93c5fd',primary100:'#dbeafe',primary50:'#eff6ff',accent:'#db2777',accentLight:'#fdf2f8',pageBg:'#f8fafc',cardBg:'#ffffff',borderColor:'#e2e8f0',textPrimary:'#1e293b',textMuted:'#475569',textFaint:'#94a3b8',navBg:'#ffffff',navText:'#1e293b',heroFrom:'#0a1628',heroTo:'#1a3a6e',fontBody:'Inter',fontHeading:'Playfair Display',radiusScale:'1',customCSS:''};
  res.json({ success:true, theme:themeSettings });
});

// ─── SITE SETTINGS (admin controlled) ────────────────────────────────────────
let siteSettings = {
  // Access gates
  studyNotesRequireLogin: true,
  videoLessonsRequireLogin: true,
  cbtFullAccessRequireLogin: false,

  // Free plan limits
  freeVideoDurationMinutes: 5,
  freeCBTQuestionsLimit: 10,
  freeCBTTimeLimit: 15,

  // Watermark / stamp
  stampEnabled: true,
  stampFreeOnly: true,
  stampText: 'EduVault.ng',

  // Common Entrance
  commonEntranceEnabled: true,
  commonEntranceDescription: 'Common Entrance past questions for top secondary schools across Nigeria.',
  ceDownloadEnabled: false,       // false = viewing only, no PDF download; true = allow download

  // Premium menu visibility
  premiumInMenuOnly: true,
};

// GET site settings (public — safe fields only)
app.get('/api/settings', (req, res) => {
  const { stampText: _s, ...safe } = siteSettings;
  res.json({ ...safe, stampText: siteSettings.stampEnabled ? siteSettings.stampText : '' });
});

// POST update site settings (admin)
app.post('/api/admin/settings', (req, res) => {
  const { password, ...updates } = req.body;
  if (password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const boolFields = ['studyNotesRequireLogin','videoLessonsRequireLogin','cbtFullAccessRequireLogin','stampEnabled','stampFreeOnly','commonEntranceEnabled','premiumInMenuOnly','ceDownloadEnabled'];
  boolFields.forEach(f => { if (updates[f] !== undefined) updates[f] = updates[f] === true || updates[f] === 'true'; });
  const numFields = ['freeVideoDurationMinutes','freeCBTQuestionsLimit','freeCBTTimeLimit'];
  numFields.forEach(f => { if (updates[f] !== undefined) updates[f] = parseInt(updates[f]) || 0; });
  siteSettings = { ...siteSettings, ...updates };
  res.json({ success: true, settings: siteSettings });
});

// GET full settings (admin)
app.get('/api/admin/settings', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  res.json(siteSettings);
});


let featuresState = {
  cbt: { enabled:true, title:'CBT Practice', subtitle:'Simulate Real Exam Conditions', description:'Practice with timed CBT tests that mirror the exact format of JAMB, WAEC, and NECO. Get instant scores, track progress, and identify your weak areas.', icon:'🖥', badge:'Free Trial', badgeColor:'#16a34a', link:'/cbt.html', buttonText:'Start Practicing Free', stats:[{label:'Practice Tests',value:'500+'},{label:'Questions',value:'10,000+'},{label:'Avg. Pass Rate',value:'89%'}], subjects:['Mathematics','English Language','Physics','Chemistry','Biology','Economics','Government','Literature'] },
  videos: { enabled:true, title:'Video Lessons', subtitle:'Learn from Top Nigerian Teachers', description:'High-quality video lessons covering every WAEC and JAMB syllabus topic. Watch at your own pace, rewind, replay — study on your terms.', icon:'🎬', badge:'New', badgeColor:'#0ea5e9', link:'#videos', buttonText:'Watch Lessons', items:[{title:'WAEC Mathematics Series',lessons:24,teacher:'Mr. Adeyemi',icon:'📐'},{title:'JAMB English Masterclass',lessons:18,teacher:'Mrs. Okafor',icon:'📝'},{title:'Physics for JAMB & WAEC',lessons:30,teacher:'Dr. Ibrahim',icon:'⚛️'},{title:'Chemistry Step by Step',lessons:22,teacher:'Mrs. Bello',icon:'🧪'}] },
  notes: { enabled:true, title:'Study Notes', subtitle:'Concise, Exam-Focused Summaries', description:'Expertly crafted study notes covering all WAEC, JAMB, and NECO topics. Each note is structured around the syllabus so you cover exactly what will be tested.', icon:'📓', badge:'Popular', badgeColor:'#d97706', link:'#notes', buttonText:'Browse Study Notes', features:['Covers full WAEC & JAMB syllabus','Written by experienced teachers','Downloadable PDF format','Updated for 2024/2025 exams','Diagrams and summary tables','Key points highlighted'] },
  ai: { enabled:true, title:'AI Study Helper', subtitle:'Your Personal 24/7 Tutor', description:'Ask any question about your studies and get instant, detailed answers. Solve past questions, get step-by-step workings, and generate practice quizzes on any topic.', icon:'🤖', badge:'Beta', badgeColor:'#7c3aed', link:'/ai-helper.html', buttonText:'Try AI Helper Now', capabilities:[{icon:'💬',text:'Ask unlimited study questions'},{icon:'🔢',text:'Step-by-step maths solutions'},{icon:'📋',text:'Generate practice quizzes'},{icon:'🌙',text:'Available 24 hours a day'},{icon:'📖',text:'Explain any topic simply'},{icon:'✅',text:'Mark your essay answers'}] },
  premium: { enabled:true, title:'Premium Plan', subtitle:'Unlimited Access to Everything', description:'One plan. Every resource. Stop buying individual papers — get full access to all past questions, video lessons, CBT practice, study notes, and AI help.', icon:'👑', badge:'Best Value', badgeColor:'#d97706', plans:[{label:'Monthly',duration:'1 Month',price:3500,popular:false},{label:'Termly',duration:'3 Months',price:8500,popular:true},{label:'Annual',duration:'12 Months',price:22000,popular:false}], features:['All past questions — WAEC, JAMB, NECO (15 years)','Unlimited CBT practice tests with timer','Full video lesson library (all subjects)','All study notes — read online or download PDF','Unlimited AI Study Helper sessions','Early access to new content','Priority WhatsApp support','Study progress tracker'], buttonText:'Get Premium Access', guaranteeText:'7-day money-back guarantee. No questions asked.' }
};

// Common Entrance papers store
const cePapers = new Map();

// GET CE papers (public)
app.get('/api/ce-papers', (req, res) => {
  const { schoolId, subject } = req.query;
  let list = [...cePapers.values()];
  if (schoolId) list = list.filter(p => p.schoolId === schoolId);
  if (subject) list = list.filter(p => p.subject === subject);
  res.json(list.map(({ filePath, ...safe }) => safe));
});

// POST add CE paper (admin)
app.post('/api/admin/ce-papers', upload.single('file'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const { schoolId, schoolName, subject, year, price, description } = req.body;
  if (!schoolId || !subject) return res.status(400).json({ error: 'School and subject required' });
  const paper = {
    id: `cep_${uuidv4().slice(0,8)}`,
    schoolId, schoolName, subject, year: year || new Date().getFullYear(),
    price: parseInt(price) || 0, description: description || '',
    filePath: req.file ? `uploads/past-questions/${req.file.filename}` : null,
    filename: req.file ? req.file.originalname : null,
    fileSize: req.file ? req.file.size : 0,
    uploadedAt: new Date().toISOString()
  };
  cePapers.set(paper.id, paper);
  res.json({ success: true, paper: (({ filePath, ...s }) => s)(paper) });
});

// ─── AUTH MIDDLEWARE ──────────────────────────────────────────────────────────
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = users.get(decoded.email);
    if (!req.user) return res.status(401).json({ error: 'User not found' });
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// ─── USER AUTH ROUTES ─────────────────────────────────────────────────────────

// POST /api/auth/signup
app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password, phone } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, and password are required' });
  if (users.has(email.toLowerCase())) return res.status(409).json({ error: 'An account with this email already exists' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const hashed = await bcrypt.hash(password, 10);
  const user = {
    id: `usr_${uuidv4().slice(0, 8)}`,
    name, email: email.toLowerCase(), phone: phone || '',
    passwordHash: hashed, role: 'user',
    purchases: [], createdAt: new Date().toISOString()
  };
  users.set(email.toLowerCase(), user);

  const token = jwt.sign({ email: user.email, id: user.id }, JWT_SECRET, { expiresIn: '30d' });
  const { passwordHash, ...safeUser } = user;
  res.json({ success: true, token, user: safeUser });
});

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const user = users.get(email.toLowerCase());
  if (!user) return res.status(401).json({ error: 'No account found with this email' });

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Incorrect password' });

  const token = jwt.sign({ email: user.email, id: user.id }, JWT_SECRET, { expiresIn: '30d' });
  const { passwordHash, ...safeUser } = user;
  res.json({ success: true, token, user: safeUser });
});

// GET /api/auth/me
app.get('/api/auth/me', authMiddleware, (req, res) => {
  const { passwordHash, ...safeUser } = req.user;
  res.json(safeUser);
});

// GET /api/auth/users (admin)
app.get('/api/admin/users', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const list = [...users.values()].map(({ passwordHash, ...u }) => u);
  res.json({ total: list.length, users: list });
});

// ─── TEACHER AUTH MIDDLEWARE ──────────────────────────────────────────────────
function teacherAuth(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'teacher') return res.status(403).json({ error: 'Teacher access required' });
    req.teacher = teachers.get(decoded.email);
    if (!req.teacher) return res.status(401).json({ error: 'Teacher account not found' });
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

// ─── TEACHER AUTH ROUTES ──────────────────────────────────────────────────────

// POST /api/teacher/signup
app.post('/api/teacher/signup', upload.single('avatar'), async (req, res) => {
  const { name, email, password, phone, qualification, subjects, bio, experience } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email, and password are required' });
  if (teachers.has(email.toLowerCase())) return res.status(409).json({ error: 'A teacher account with this email already exists' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const hashed = await bcrypt.hash(password, 10);
  const teacher = {
    id: `tch_${uuidv4().slice(0,8)}`,
    name, email: email.toLowerCase(),
    phone: phone || '', qualification: qualification || '',
    subjects: subjects ? subjects.split(',').map(s => s.trim()) : [],
    bio: bio || '', experience: experience || '',
    avatar: req.file ? `/uploads/teacher-avatars/${req.file.filename}` : null,
    passwordHash: hashed, role: 'teacher',
    status: 'active',          // teacher account status
    verified: false,           // admin-verified teacher badge
    totalUploads: 0, approvedUploads: 0,
    createdAt: new Date().toISOString()
  };
  teachers.set(email.toLowerCase(), teacher);

  const token = jwt.sign({ email: teacher.email, id: teacher.id, role: 'teacher' }, JWT_SECRET, { expiresIn: '30d' });
  const { passwordHash, ...safe } = teacher;
  res.json({ success: true, token, teacher: safe });
});

// POST /api/teacher/login
app.post('/api/teacher/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  const teacher = teachers.get(email.toLowerCase());
  if (!teacher) return res.status(401).json({ error: 'No teacher account found with this email' });
  const valid = await bcrypt.compare(password, teacher.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Incorrect password' });
  const token = jwt.sign({ email: teacher.email, id: teacher.id, role: 'teacher' }, JWT_SECRET, { expiresIn: '30d' });
  const { passwordHash, ...safe } = teacher;
  res.json({ success: true, token, teacher: safe });
});

// GET /api/teacher/me
app.get('/api/teacher/me', teacherAuth, (req, res) => {
  const { passwordHash, ...safe } = req.teacher;
  res.json(safe);
});

// GET teacher's own submissions
app.get('/api/teacher/submissions', teacherAuth, (req, res) => {
  const list = [...teacherSubmissions.values()].filter(s => s.teacherEmail === req.teacher.email);
  res.json(list);
});

// POST submit a material (PDF, DOC, image, etc.)
app.post('/api/teacher/submit/material', teacherAuth, upload.single('file'), (req, res) => {
  const { title, subject, level, class: cls, type, term, price, description, tags } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });
  if (!req.file) return res.status(400).json({ error: 'File is required' });

  const sub = {
    id: `sub_${uuidv4().slice(0,8)}`,
    kind: 'material',
    teacherEmail: req.teacher.email,
    teacherName: req.teacher.name,
    teacherId: req.teacher.id,
    title, subject: subject || 'General',
    level: level || 'sss', class: cls || 'SSS 1',
    type: type || 'notes', term: term || 'All Terms',
    price: parseInt(price) || 0,
    description: description || '',
    tags: tags ? tags.split(',').map(t => t.trim()) : [],
    filename: req.file.originalname,
    filePath: `uploads/teacher-materials/${req.file.filename}`,
    fileSize: req.file.size,
    mimetype: req.file.mimetype,
    status: 'pending',        // pending | approved | rejected
    adminNote: '',
    submittedAt: new Date().toISOString(),
    reviewedAt: null,
    publishedAt: null
  };
  teacherSubmissions.set(sub.id, sub);

  // Update teacher upload count
  req.teacher.totalUploads = (req.teacher.totalUploads || 0) + 1;
  teachers.set(req.teacher.email, req.teacher);

  res.json({ success: true, submission: sub });
});

// POST submit a video lesson
app.post('/api/teacher/submit/video', teacherAuth, upload.fields([
  { name: 'video', maxCount: 1 },
  { name: 'thumbnail', maxCount: 1 }
]), (req, res) => {
  const { title, subject, level, cls, description, duration, youtubeUrl } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });
  const videoFile = req.files?.video?.[0];
  const thumbFile = req.files?.thumbnail?.[0];
  if (!videoFile && !youtubeUrl) return res.status(400).json({ error: 'Upload a video file or provide a YouTube URL' });

  const sub = {
    id: `sub_${uuidv4().slice(0,8)}`,
    kind: 'video',
    teacherEmail: req.teacher.email,
    teacherName: req.teacher.name,
    teacherId: req.teacher.id,
    title, subject: subject || 'General',
    level: level || 'sss', class: cls || '',
    description: description || '',
    duration: duration || '',
    youtubeUrl: youtubeUrl || null,
    filePath: videoFile ? `uploads/teacher-videos/${videoFile.filename}` : null,
    filename: videoFile ? videoFile.originalname : null,
    fileSize: videoFile ? videoFile.size : 0,
    thumbnail: thumbFile ? `/uploads/teacher-avatars/${thumbFile.filename}` : null,
    status: 'pending',
    adminNote: '',
    submittedAt: new Date().toISOString(),
    reviewedAt: null
  };
  teacherSubmissions.set(sub.id, sub);
  req.teacher.totalUploads = (req.teacher.totalUploads || 0) + 1;
  teachers.set(req.teacher.email, req.teacher);
  res.json({ success: true, submission: sub });
});

// DELETE teacher's own submission (only if still pending)
app.delete('/api/teacher/submissions/:id', teacherAuth, (req, res) => {
  const sub = teacherSubmissions.get(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Not found' });
  if (sub.teacherEmail !== req.teacher.email) return res.status(403).json({ error: 'Forbidden' });
  if (sub.status === 'approved') return res.status(400).json({ error: 'Cannot delete an approved submission' });
  teacherSubmissions.delete(req.params.id);
  res.json({ success: true });
});

// ─── ADMIN TEACHER ROUTES ─────────────────────────────────────────────────────

// GET all teachers (admin)
app.get('/api/admin/teachers', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const list = [...teachers.values()].map(({ passwordHash, ...t }) => ({
    ...t,
    submissionCount: [...teacherSubmissions.values()].filter(s => s.teacherEmail === t.email).length,
    pendingCount: [...teacherSubmissions.values()].filter(s => s.teacherEmail === t.email && s.status === 'pending').length,
  }));
  res.json({ total: list.length, teachers: list });
});

// PATCH verify/suspend a teacher (admin)
app.patch('/api/admin/teachers/:email', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const teacher = teachers.get(req.params.email);
  if (!teacher) return res.status(404).json({ error: 'Teacher not found' });
  const { verified, status } = req.body;
  if (verified !== undefined) teacher.verified = verified;
  if (status !== undefined) teacher.status = status;
  teachers.set(teacher.email, teacher);
  res.json({ success: true, teacher: (({ passwordHash, ...t }) => t)(teacher) });
});

// GET all submissions (admin) — with filters
app.get('/api/admin/submissions', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const { status, kind } = req.query;
  let list = [...teacherSubmissions.values()];
  if (status) list = list.filter(s => s.status === status);
  if (kind) list = list.filter(s => s.kind === kind);
  list.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  res.json({ total: list.length, pending: list.filter(s => s.status === 'pending').length, submissions: list });
});

// PATCH approve/reject a submission (admin)
app.patch('/api/admin/submissions/:id', async (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const sub = teacherSubmissions.get(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Not found' });
  const { status, adminNote } = req.body;
  sub.status = status;
  sub.adminNote = adminNote || '';
  sub.reviewedAt = new Date().toISOString();

  // If approved material → auto-publish to schoolMaterials
  if (status === 'approved' && sub.kind === 'material') {
    sub.publishedAt = new Date().toISOString();
    const matId = `mat_${uuidv4().slice(0,8)}`;
    schoolMaterials.set(matId, {
      id: matId, level: sub.level, class: sub.class,
      subject: sub.subject, title: sub.title, type: sub.type,
      term: sub.term || 'All Terms', price: sub.price,
      description: sub.description, tags: sub.tags,
      file: sub.filePath, filename: sub.filename,
      pages: 0, active: true, downloads: 0,
      teacherName: sub.teacherName, teacherId: sub.teacherId,
      uploadedAt: sub.publishedAt, submissionId: sub.id
    });
    // Update teacher approved count
    const teacher = teachers.get(sub.teacherEmail);
    if (teacher) { teacher.approvedUploads = (teacher.approvedUploads || 0) + 1; teachers.set(teacher.email, teacher); }
  }

  teacherSubmissions.set(sub.id, sub);
  res.json({ success: true, submission: sub });

  // Send notification email to teacher
  try {
    const teacher = teachers.get(sub.teacherEmail);
    if (teacher && process.env.EMAIL_USER) {
      const transporter = require('nodemailer').createTransport({ host: process.env.EMAIL_HOST||'smtp.gmail.com', port:587, secure:false, auth:{user:process.env.EMAIL_USER,pass:process.env.EMAIL_PASS} });
      const isApproved = status === 'approved';
      await transporter.sendMail({
        from: `"EduVault" <${process.env.EMAIL_USER}>`,
        to: teacher.email,
        subject: isApproved ? `✅ Your content is LIVE — ${sub.title}` : `📋 Submission update — ${sub.title}`,
        html: `<div style="font-family:Inter,sans-serif;max-width:560px;margin:0 auto;background:#0f2044;color:#e8e4da;padding:36px;border-radius:12px">
          <img src="${process.env.BASE_URL||''}/images/logo-nav.png" alt="EduVault" style="height:32px;margin-bottom:18px;filter:brightness(0) invert(1)"/>
          <h2 style="color:${isApproved?'#a5f3fc':'#fca5a5'};font-size:20px;margin-bottom:10px">${isApproved?'🎉 Content Approved!':'📋 Submission Reviewed'}</h2>
          <p style="color:rgba(255,255,255,.75);font-size:14px;line-height:1.7;margin-bottom:18px">Hello ${teacher.name}, your submission <strong>"${sub.title}"</strong> has been ${isApproved?'<strong style="color:#a5f3fc">approved and is now live</strong> on EduVault':'<strong style="color:#fca5a5">reviewed</strong>'}.</p>
          ${adminNote ? `<div style="background:rgba(255,255,255,.08);border-left:3px solid ${isApproved?'#a5f3fc':'#fca5a5'};padding:12px 16px;border-radius:0 8px 8px 0;font-size:13px;color:rgba(255,255,255,.8);margin-bottom:16px"><strong>Admin note:</strong> ${adminNote}</div>` : ''}
          <a href="${process.env.BASE_URL||'http://localhost:3000'}/teacher-dashboard.html" style="background:${isApproved?'#0e7490':'#1d4ed8'};color:white;padding:12px 24px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;display:inline-block">View My Dashboard →</a>
          <p style="color:rgba(255,255,255,.3);font-size:12px;margin-top:24px">EduVault Teacher Portal · Powered by ZAI NOVA LTD</p>
        </div>`
      });
    }
  } catch {}
});

// GET view a submission file
app.get('/api/submissions/:id/view', (req, res) => {
  const sub = teacherSubmissions.get(req.params.id);
  if (!sub) return res.status(404).json({ error: 'Not found' });
  if (!sub.filePath) return res.status(404).json({ error: 'No file' });
  const fp = path.join(__dirname, sub.filePath);
  if (!fs.existsSync(fp)) return res.status(404).json({ error: 'File not found on disk' });
  res.sendFile(fp, { headers: { 'Content-Disposition': 'inline' } });
});

// ─── SCHOOL ROUTES ────────────────────────────────────────────────────────────

// GET all schools (public)
app.get('/api/schools', (req, res) => {
  const list = [...schools.values()].map(s => ({
    ...s,
    paperCount: [...schoolPapers.values()].filter(p => p.schoolId === s.id).length
  }));
  res.json(list);
});

// GET single school + its papers (public)
app.get('/api/schools/:id', (req, res) => {
  const school = schools.get(req.params.id);
  if (!school) return res.status(404).json({ error: 'School not found' });
  const papers = [...schoolPapers.values()].filter(p => p.schoolId === req.params.id)
    .map(({ filePath, ...safe }) => safe);
  res.json({ ...school, papers });
});

// POST create school (admin)
app.post('/api/admin/schools', upload.single('logo'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });

  const { name, state, type, description, website } = req.body;
  if (!name) return res.status(400).json({ error: 'School name is required' });

  const school = {
    id: `sch_${uuidv4().slice(0, 8)}`,
    name, state: state || '', type: type || 'secondary',
    description: description || '',
    website: website || '',
    logo: req.file ? `/uploads/logos/${req.file.filename}` : null,
    createdAt: new Date().toISOString()
  };
  schools.set(school.id, school);
  res.json({ success: true, school });
});

// PUT update school (admin)
app.put('/api/admin/schools/:id', upload.single('logo'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });

  const school = schools.get(req.params.id);
  if (!school) return res.status(404).json({ error: 'School not found' });

  const updates = { ...req.body };
  if (req.file) updates.logo = `/uploads/logos/${req.file.filename}`;

  const updated = { ...school, ...updates };
  schools.set(req.params.id, updated);
  res.json({ success: true, school: updated });
});

// DELETE school (admin)
app.delete('/api/admin/schools/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  if (!schools.has(req.params.id)) return res.status(404).json({ error: 'School not found' });
  schools.delete(req.params.id);
  // Also delete papers
  [...schoolPapers.entries()].filter(([,p]) => p.schoolId === req.params.id)
    .forEach(([id]) => schoolPapers.delete(id));
  res.json({ success: true });
});

// POST upload past question paper to a school (admin)
app.post('/api/admin/schools/:id/papers', upload.single('file'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });

  const school = schools.get(req.params.id);
  if (!school) return res.status(404).json({ error: 'School not found' });
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

  const { subject, year, examType, class: cls, price, description } = req.body;
  const paper = {
    id: `ppr_${uuidv4().slice(0, 8)}`,
    schoolId: req.params.id,
    schoolName: school.name,
    subject: subject || 'General',
    year: year || new Date().getFullYear().toString(),
    examType: examType || 'Internal',
    class: cls || '',
    price: parseInt(price) || 0,
    description: description || '',
    filename: req.file.originalname,
    filePath: `uploads/past-questions/${req.file.filename}`,
    fileSize: req.file.size,
    downloads: 0,
    uploadedAt: new Date().toISOString()
  };
  schoolPapers.set(paper.id, paper);
  res.json({ success: true, paper: (({ filePath, ...safe }) => safe)(paper) });
});

// DELETE paper (admin)
app.delete('/api/admin/papers/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  if (!schoolPapers.has(req.params.id)) return res.status(404).json({ error: 'Paper not found' });
  schoolPapers.delete(req.params.id);
  res.json({ success: true });
});

// GET download paper (authenticated users)
app.get('/api/papers/:id/download', authMiddleware, (req, res) => {
  const paper = schoolPapers.get(req.params.id);
  if (!paper) return res.status(404).json({ error: 'Paper not found' });

  // Check if free or if user purchased
  if (paper.price > 0) {
    const hasPurchased = req.user.purchases?.includes(paper.id);
    if (!hasPurchased) return res.status(403).json({ error: 'Purchase required', price: paper.price });
  }

  paper.downloads++;
  const filePath = path.join(__dirname, paper.filePath);
  if (!fs.existsSync(filePath)) {
    return res.json({ message: 'File ready (demo mode)', paper: paper.subject });
  }
  res.download(filePath, `${paper.schoolName} - ${paper.subject} ${paper.year}.pdf`);
});

// GET all papers for admin
app.get('/api/admin/papers', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const papers = [...schoolPapers.values()].map(({ filePath, ...safe }) => safe);
  res.json({ total: papers.length, papers });
});

// ─── NOTICE ROUTES ────────────────────────────────────────────────────────────
app.get('/api/notice', (req, res) => res.json(noticeState));
app.post('/api/admin/notice', (req, res) => {
  const { password, ...updates } = req.body;
  if (password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  noticeState = { ...noticeState, ...updates };
  res.json({ success: true, notice: noticeState });
});

app.post('/api/admin/login', (req, res) => {
  if (req.body.password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Wrong password' });
  res.json({ success: true });
});

// ─── FEATURES ROUTES ──────────────────────────────────────────────────────────
app.get('/api/features', (req, res) => res.json(featuresState));
app.post('/api/admin/features/:key', (req, res) => {
  const { password, ...updates } = req.body;
  if (password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const key = req.params.key;
  if (!featuresState[key]) return res.status(404).json({ error: 'Feature not found' });
  featuresState[key] = { ...featuresState[key], ...updates };
  res.json({ success: true, feature: featuresState[key] });
});
app.post('/api/admin/features', (req, res) => {
  const { password, ...updates } = req.body;
  if (password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  Object.keys(updates).forEach(k => { if (featuresState[k]) featuresState[k] = { ...featuresState[k], ...updates[k] }; });
  res.json({ success: true, features: featuresState });
});

// ─── PRODUCTS ROUTES ──────────────────────────────────────────────────────────
app.get('/api/products', (req, res) => {
  const { category, exam, search } = req.query;
  let filtered = [...products];
  if (category && category !== 'all') filtered = filtered.filter(p => p.category === category);
  if (exam) filtered = filtered.filter(p => p.exam === exam);
  if (search) { const q = search.toLowerCase(); filtered = filtered.filter(p => p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || (p.tags && p.tags.some(t => t.toLowerCase().includes(q)))); }
  res.json(filtered.map(({ file, ...rest }) => rest));
});

app.get('/api/products/:id', (req, res) => {
  const product = products.find(p => p.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const { file, ...safe } = product;
  res.json(safe);
});

// GET preview (sample) — no auth needed, returns demo content
app.get('/api/download-preview/:productId', (req, res) => {
  const product = products.find(p => p.id === req.params.productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const filePath = path.join(__dirname, product.file);
  if (fs.existsSync(filePath)) {
    return res.download(filePath, `Preview — ${product.title}.pdf`);
  }
  // Return a JSON preview description when file not uploaded yet
  res.json({
    preview: true,
    title: product.title,
    description: product.description,
    pages: product.pages,
    message: 'Upload the actual PDF file to enable online preview.'
  });
});

// ─── PAYMENT ROUTES ───────────────────────────────────────────────────────────
app.post('/api/payment/initialize', async (req, res) => {
  const { productId, email, name } = req.body;
  if (!productId || !email || !name) return res.status(400).json({ error: 'Missing required fields' });
  const product = products.find(p => p.id === productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const reference = `EDU-${uuidv4().slice(0, 8).toUpperCase()}`;
  pendingOrders.set(reference, { reference, productId, email, name, amount: product.price * 100, productTitle: product.title, createdAt: new Date() });
  try {
    const response = await axios.post('https://api.paystack.co/transaction/initialize',
      { email, amount: product.price * 100, reference, callback_url: `${process.env.BASE_URL || 'http://localhost:3000'}/payment/callback` },
      { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' } }
    );
    res.json({ success: true, authorizationUrl: response.data.data.authorization_url, reference });
  } catch (error) {
    console.error('Paystack error:', error.response?.data || error.message);
    res.status(500).json({ error: 'Payment initialization failed' });
  }
});

app.get('/payment/callback', async (req, res) => {
  const { reference } = req.query;
  if (!reference) return res.redirect('/?error=no_reference');
  try {
    const verification = await axios.get(`https://api.paystack.co/transaction/verify/${reference}`, { headers: { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}` } });
    const data = verification.data.data;
    if (data.status === 'success') {
      const order = pendingOrders.get(reference);
      if (!order) return res.redirect('/?error=order_not_found');
      completedOrders.set(reference, { ...order, paidAt: new Date() });
      pendingOrders.delete(reference);
      await sendDownloadEmail(order);
      res.redirect(`/success.html?ref=${reference}&product=${encodeURIComponent(order.productTitle)}&email=${encodeURIComponent(order.email)}`);
    } else { res.redirect('/?error=payment_failed'); }
  } catch (err) { res.redirect('/?error=verification_failed'); }
});

app.get('/api/download/:reference', (req, res) => {
  const order = completedOrders.get(req.params.reference);
  if (!order) return res.status(403).json({ error: 'Invalid or expired download link' });
  const product = products.find(p => p.id === order.productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  const filePath = path.join(__dirname, product.file);
  if (!fs.existsSync(filePath)) return res.json({ message: 'Download ready (demo)', product: product.title });
  res.download(filePath, `${product.title}.pdf`);
});

// ─── SECONDARY MATERIALS STORE ──────────────────────────────────────────────
const secMaterials = new Map();

const SECONDARY_SEED = [
  // JSS1
  { id:'sec_001', level:'jss', classLevel:'JSS 1', subject:'Mathematics', title:'JSS 1 Mathematics — Full Term Notes & Exercises', description:'Complete JSS 1 Maths covering whole numbers, fractions, decimals, basic algebra, and geometry with worked examples and practice questions.', type:'notes', term:'All Terms', price:500, pages:96, rating:4.8, reviews:143, bestseller:true, tags:['JSS1','Mathematics','Notes'], file:'products/jss1-maths.pdf' },
  { id:'sec_002', level:'jss', classLevel:'JSS 1', subject:'English Language', title:'JSS 1 English Language — Grammar & Comprehension Pack', description:'Covers parts of speech, sentence structure, comprehension passages, letter writing, and vocabulary development for JSS 1 students.', type:'notes', term:'All Terms', price:500, pages:88, rating:4.7, reviews:112, bestseller:false, tags:['JSS1','English','Notes'], file:'products/jss1-english.pdf' },
  { id:'sec_003', level:'jss', classLevel:'JSS 1', subject:'Basic Science', title:'JSS 1 Basic Science — Study Guide', description:'Living and non-living things, states of matter, simple machines, human body systems — all topics for JSS 1 explained with diagrams.', type:'notes', term:'All Terms', price:500, pages:80, rating:4.6, reviews:89, bestseller:false, tags:['JSS1','Science','Notes'], file:'products/jss1-science.pdf' },
  // JSS2
  { id:'sec_004', level:'jss', classLevel:'JSS 2', subject:'Mathematics', title:'JSS 2 Mathematics — Past Questions & Answers', description:'Three years of JSS 2 Mathematics past questions (1st, 2nd, 3rd term) with full solutions and marking guide.', type:'past_questions', term:'All Terms', price:700, pages:120, rating:4.9, reviews:201, bestseller:true, tags:['JSS2','Mathematics','Past Questions'], file:'products/jss2-maths-pq.pdf' },
  { id:'sec_005', level:'jss', classLevel:'JSS 2', subject:'Social Studies', title:'JSS 2 Social Studies — Complete Notes', description:'Government, citizenship, culture, economy, and social issues for JSS 2, structured around the Nigerian curriculum.', type:'notes', term:'All Terms', price:500, pages:76, rating:4.5, reviews:67, bestseller:false, tags:['JSS2','Social Studies'], file:'products/jss2-social.pdf' },
  { id:'sec_006', level:'jss', classLevel:'JSS 3', subject:'Mathematics', title:'JSS 3 BECE Mathematics — 5-Year Past Questions', description:'5-year compilation of BECE Mathematics past questions with step-by-step solutions. Ideal for JSS 3 students preparing for exams.', type:'past_questions', term:'BECE Prep', price:800, pages:140, rating:4.9, reviews:287, bestseller:true, tags:['JSS3','Mathematics','BECE'], file:'products/jss3-bece-maths.pdf' },
  { id:'sec_007', level:'jss', classLevel:'JSS 3', subject:'English Language', title:'JSS 3 BECE English Language — Past Questions & Answers', description:'Complete BECE English past questions with detailed answers covering comprehension, grammar, oral English and essay writing.', type:'past_questions', term:'BECE Prep', price:800, pages:128, rating:4.8, reviews:213, bestseller:true, tags:['JSS3','English','BECE'], file:'products/jss3-bece-english.pdf' },
  { id:'sec_008', level:'jss', classLevel:'JSS 3', subject:'Basic Science', title:'JSS 3 BECE Basic Science Past Questions', description:'BECE Basic Science questions covering genetics, energy, chemicals, ecology, and technology. Fully solved with explanations.', type:'past_questions', term:'BECE Prep', price:700, pages:110, rating:4.7, reviews:156, bestseller:false, tags:['JSS3','Science','BECE'], file:'products/jss3-bece-science.pdf' },
  // SSS1
  { id:'sec_009', level:'sss', classLevel:'SSS 1', subject:'Mathematics', title:'SSS 1 Mathematics — Comprehensive Notes & Practice', description:'Number theory, sets, basic algebra, trigonometry introduction, statistics, and coordinate geometry covered for SSS 1.', type:'notes', term:'All Terms', price:800, pages:148, rating:4.8, reviews:178, bestseller:false, tags:['SSS1','Mathematics','Notes'], file:'products/sss1-maths.pdf' },
  { id:'sec_010', level:'sss', classLevel:'SSS 1', subject:'Physics', title:'SSS 1 Physics — Complete Study Pack', description:'Scalars and vectors, motion, forces, energy, heat, light, and waves — complete SSS 1 Physics with diagrams and solved examples.', type:'notes', term:'All Terms', price:800, pages:136, rating:4.7, reviews:134, bestseller:false, tags:['SSS1','Physics'], file:'products/sss1-physics.pdf' },
  { id:'sec_011', level:'sss', classLevel:'SSS 1', subject:'Chemistry', title:'SSS 1 Chemistry — Study Notes', description:'Introduction to chemistry, atomic structure, chemical bonding, stoichiometry, and acids/bases for SSS 1 students.', type:'notes', term:'All Terms', price:800, pages:122, rating:4.6, reviews:98, bestseller:false, tags:['SSS1','Chemistry'], file:'products/sss1-chemistry.pdf' },
  { id:'sec_012', level:'sss', classLevel:'SSS 1', subject:'Biology', title:'SSS 1 Biology — Full Notes & Diagrams', description:'Cell biology, genetics introduction, ecology, nutrition, human biology — all SSS 1 Biology topics with labelled diagrams.', type:'notes', term:'All Terms', price:800, pages:130, rating:4.8, reviews:167, bestseller:true, tags:['SSS1','Biology'], file:'products/sss1-biology.pdf' },
  // SSS2
  { id:'sec_013', level:'sss', classLevel:'SSS 2', subject:'Mathematics', title:'SSS 2 Mathematics — Past Questions & Worked Solutions', description:'Three-year compilation of SSS 2 Maths past questions with complete solutions — perfect WAEC and JAMB preparation.', type:'past_questions', term:'All Terms', price:1000, pages:168, rating:4.9, reviews:312, bestseller:true, tags:['SSS2','Mathematics','Past Questions'], file:'products/sss2-maths-pq.pdf' },
  { id:'sec_014', level:'sss', classLevel:'SSS 2', subject:'Economics', title:'SSS 2 Economics — Complete Notes', description:'Demand and supply, national income, money and banking, international trade and Nigerian economic history for SSS 2.', type:'notes', term:'All Terms', price:800, pages:118, rating:4.6, reviews:89, bestseller:false, tags:['SSS2','Economics'], file:'products/sss2-economics.pdf' },
  { id:'sec_015', level:'sss', classLevel:'SSS 2', subject:'Government', title:'SSS 2 Government — Study Notes', description:'Principles of government, Nigerian constitution, political parties, organs of government, and international relations.', type:'notes', term:'All Terms', price:800, pages:114, rating:4.5, reviews:76, bestseller:false, tags:['SSS2','Government'], file:'products/sss2-government.pdf' },
  // SSS3
  { id:'sec_016', level:'sss', classLevel:'SSS 3', subject:'Mathematics', title:'SSS 3 WAEC/JAMB Mathematics — 10-Year Past Questions', description:'Comprehensive 10-year WAEC and JAMB Mathematics past questions with full marking schemes and step-by-step solutions.', type:'past_questions', term:'WAEC/JAMB Prep', price:1500, pages:312, rating:4.9, reviews:456, bestseller:true, tags:['SSS3','Mathematics','WAEC','JAMB'], file:'products/sss3-maths-waec-jamb.pdf' },
  { id:'sec_017', level:'sss', classLevel:'SSS 3', subject:'English Language', title:'SSS 3 WAEC English Language — Past Questions Bundle', description:'10-year WAEC English Language past questions covering comprehension, summary, lexis, structure, oral English, and essay.', type:'past_questions', term:'WAEC Prep', price:1200, pages:280, rating:4.9, reviews:389, bestseller:true, tags:['SSS3','English','WAEC'], file:'products/sss3-english-waec.pdf' },
  { id:'sec_018', level:'sss', classLevel:'SSS 3', subject:'Physics', title:'SSS 3 WAEC/JAMB Physics — Complete Past Questions', description:'WAEC and JAMB Physics past questions with answers, theory and objectives. Covers all topics including electricity, waves, and nuclear physics.', type:'past_questions', term:'WAEC/JAMB Prep', price:1500, pages:296, rating:4.8, reviews:267, bestseller:true, tags:['SSS3','Physics','WAEC'], file:'products/sss3-physics.pdf' },
  { id:'sec_019', level:'sss', classLevel:'SSS 3', subject:'Chemistry', title:'SSS 3 WAEC/JAMB Chemistry — Past Questions & Answers', description:'WAEC Chemistry practicals and theory past questions with model answers, equations, and diagrams for SSS 3 students.', type:'past_questions', term:'WAEC/JAMB Prep', price:1500, pages:288, rating:4.7, reviews:198, bestseller:false, tags:['SSS3','Chemistry','WAEC'], file:'products/sss3-chemistry.pdf' },
  { id:'sec_020', level:'sss', classLevel:'SSS 3', subject:'Biology', title:'SSS 3 WAEC/JAMB Biology — Solved Past Questions', description:'Complete Biology past questions for WAEC and JAMB with detailed answers, diagrams, and explanations of all mark schemes.', type:'past_questions', term:'WAEC/JAMB Prep', price:1500, pages:270, rating:4.8, reviews:234, bestseller:true, tags:['SSS3','Biology','WAEC'], file:'products/sss3-biology.pdf' },
];
SECONDARY_SEED.forEach(m => secMaterials.set(m.id, m));

// GET all secondary materials (public)
app.get('/api/secondary', (req, res) => {
  const { level, classLevel, subject, type, search } = req.query;
  let list = [...secMaterials.values()];
  if (level && level !== 'all') list = list.filter(m => m.level === level);
  if (classLevel) list = list.filter(m => m.classLevel === classLevel);
  if (subject) list = list.filter(m => m.subject === subject);
  if (type && type !== 'all') list = list.filter(m => m.type === type);
  if (search) { const q = search.toLowerCase(); list = list.filter(m => m.title.toLowerCase().includes(q) || m.subject.toLowerCase().includes(q) || m.classLevel.toLowerCase().includes(q) || (m.tags||[]).join(' ').toLowerCase().includes(q)); }
  res.json(list.map(({ file, ...safe }) => safe));
});

// POST create material (admin)
app.post('/api/admin/secondary', upload.single('file'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const { level, classLevel, subject, title, description, type, term, price, pages } = req.body;
  if (!title || !level || !classLevel) return res.status(400).json({ error: 'Title, level and class are required' });
  const mat = {
    id: `sec_${uuidv4().slice(0,8)}`, level, classLevel, subject: subject || 'General',
    title, description: description || '', type: type || 'notes', term: term || 'All Terms',
    price: parseInt(price) || 0, pages: parseInt(pages) || 0,
    rating: 5.0, reviews: 0, bestseller: false,
    tags: [classLevel, subject || 'General'],
    file: req.file ? `uploads/past-questions/${req.file.filename}` : null,
    createdAt: new Date().toISOString()
  };
  secMaterials.set(mat.id, mat);
  const { file, ...safe } = mat;
  res.json({ success: true, material: safe });
});

// PUT update material (admin)
app.put('/api/admin/secondary/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const mat = secMaterials.get(req.params.id);
  if (!mat) return res.status(404).json({ error: 'Not found' });
  secMaterials.set(req.params.id, { ...mat, ...req.body });
  res.json({ success: true });
});

// DELETE material (admin)
app.delete('/api/admin/secondary/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  if (!secMaterials.has(req.params.id)) return res.status(404).json({ error: 'Not found' });
  secMaterials.delete(req.params.id);
  res.json({ success: true });
});

// GET all materials for admin
app.get('/api/admin/secondary', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ total: secMaterials.size, materials: [...secMaterials.values()] });
});

// ─── SCHOOL MATERIALS STORE ───────────────────────────────────────────────────
const schoolMaterials = new Map();

// Seed sample materials
const sampleMaterials = [
  { id:'mat_ce_001', level:'common_entrance', class:'Common Entrance', subject:'Mathematics', title:'Common Entrance Mathematics Past Questions (2015–2024)', type:'past_questions', term:'All Terms', price:1200, description:'10-year collection of Common Entrance Mathematics past questions with full answers. Covers all major secondary schools in Nigeria.', tags:['Common Entrance','Maths','Entrance Exam'], downloads:0, pages:210, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_ce_002', level:'common_entrance', class:'Common Entrance', subject:'English Language', title:'Common Entrance English Language Past Questions (2015–2024)', type:'past_questions', term:'All Terms', price:1200, description:'Comprehensive English past questions for Common Entrance exams covering comprehension, grammar and vocabulary.', tags:['Common Entrance','English','Entrance Exam'], downloads:0, pages:190, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_ce_003', level:'common_entrance', class:'Common Entrance', subject:'General Knowledge', title:'Common Entrance General Knowledge Pack', type:'notes', term:'All Terms', price:1000, description:'Study guide for General Knowledge/Studies — covers Nigerian history, civic education, basic science, and current affairs for entrance exams.', tags:['Common Entrance','General Knowledge','Civics'], downloads:0, pages:150, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_ce_004', level:'common_entrance', class:'Common Entrance', subject:'Quantitative Reasoning', title:'Quantitative Reasoning for Common Entrance', type:'workbook', term:'All Terms', price:900, description:'Practice workbook with 500+ quantitative reasoning questions commonly found in JSS1 common entrance exams at leading schools.', tags:['Common Entrance','Quantitative','IQ'], downloads:0, pages:180, active:true, uploadedAt:new Date().toISOString(), file:null },
 { id:'mat_001', level:'jss', class:'JSS 1', subject:'Mathematics', title:'JSS 1 Mathematics Textbook & Exercises', type:'textbook', term:'All Terms', price:800, description:'Complete JSS 1 Mathematics covering number theory, basic algebra, geometry and data handling. Follows the Nigerian curriculum.', tags:['JSS 1','Maths','NERDC'], downloads:0, pages:180, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_002', level:'jss', class:'JSS 1', subject:'English Language', title:'JSS 1 English Language Study Guide', type:'notes', term:'All Terms', price:600, description:'Comprehensive English study guide covering grammar, comprehension, essay writing, and oral English for JSS 1 students.', tags:['JSS 1','English','Grammar'], downloads:0, pages:140, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_003', level:'jss', class:'JSS 2', subject:'Basic Science', title:'JSS 2 Basic Science Made Easy', type:'notes', term:'All Terms', price:700, description:'Clear and illustrated notes on JSS 2 Basic Science — matter, energy, living things, and environment.', tags:['JSS 2','Science','Biology'], downloads:0, pages:160, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_004', level:'jss', class:'JSS 3', subject:'Mathematics', title:'JSS 3 Mathematics Past Questions & Mock Exams', type:'past_questions', term:'All Terms', price:1000, description:'JSS 3 exit exam past questions with detailed solutions. Excellent preparation for BECE and transition to SSS.', tags:['JSS 3','Maths','BECE'], downloads:0, pages:200, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_005', level:'jss', class:'JSS 3', subject:'Basic Technology', title:'JSS 3 Basic Technology Notes & Diagrams', type:'notes', term:'All Terms', price:700, description:'Complete JSS 3 Basic Technology notes with detailed diagrams on tools, woodwork, metalwork, and drawing.', tags:['JSS 3','Basic Tech','Diagrams'], downloads:0, pages:150, active:true, uploadedAt:new Date().toISOString(), file:null },

  // SSS Materials
  { id:'mat_006', level:'sss', class:'SSS 1', subject:'Mathematics', title:'SSS 1 Further Mathematics Foundations', type:'textbook', term:'All Terms', price:1200, description:'Builds on JSS 3 Maths — introducing further algebra, trigonometry, statistics and probability for SSS 1 students.', tags:['SSS 1','Maths','Algebra'], downloads:0, pages:220, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_007', level:'sss', class:'SSS 1', subject:'Physics', title:'SSS 1 Physics: Concepts & Practice', type:'textbook', term:'All Terms', price:1200, description:'Complete SSS 1 Physics covering mechanics, waves, electricity and magnetism with practical exercises.', tags:['SSS 1','Physics','WAEC'], downloads:0, pages:240, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_008', level:'sss', class:'SSS 2', subject:'Chemistry', title:'SSS 2 Chemistry Notes & Worked Examples', type:'notes', term:'All Terms', price:1000, description:'Detailed SSS 2 Chemistry notes on organic chemistry, chemical equilibrium, and electrochemistry with worked examples.', tags:['SSS 2','Chemistry','Organic'], downloads:0, pages:190, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_009', level:'sss', class:'SSS 2', subject:'Biology', title:'SSS 2 Biology: Complete Study Pack', type:'notes', term:'All Terms', price:1000, description:'Comprehensive SSS 2 Biology covering genetics, evolution, ecology, and reproductive systems with detailed diagrams.', tags:['SSS 2','Biology','Genetics'], downloads:0, pages:200, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_010', level:'sss', class:'SSS 3', subject:'Mathematics', title:'SSS 3 Maths: WAEC/JAMB Final Prep Pack', type:'past_questions', term:'Revision', price:1500, description:'Ultimate SSS 3 Mathematics preparation — 10-year past questions for both WAEC and JAMB with full solutions.', tags:['SSS 3','Maths','WAEC','JAMB'], downloads:0, pages:300, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_011', level:'sss', class:'SSS 3', subject:'English Language', title:'SSS 3 English: WAEC Crash Course Notes', type:'notes', term:'Revision', price:1200, description:'Focused SSS 3 English revision — comprehension, essay types, oral English, and summary techniques for WAEC success.', tags:['SSS 3','English','WAEC'], downloads:0, pages:170, active:true, uploadedAt:new Date().toISOString(), file:null },
  { id:'mat_012', level:'sss', class:'SSS 3', subject:'Economics', title:'SSS 3 Economics: Theory & Practice', type:'textbook', term:'All Terms', price:1100, description:'Complete SSS 3 Economics covering microeconomics, macroeconomics, and Nigerian economic development for WAEC.', tags:['SSS 3','Economics','WAEC'], downloads:0, pages:185, active:true, uploadedAt:new Date().toISOString(), file:null },
];
sampleMaterials.forEach(m => schoolMaterials.set(m.id, m));

// GET all materials (public — with filters)
app.get('/api/materials', (req, res) => {
  const { level, class: cls, subject, type, search } = req.query;
  let list = [...schoolMaterials.values()].filter(m => m.active);
  if (level && level !== 'all') list = list.filter(m => m.level === level);
  if (cls) list = list.filter(m => m.class === cls);
  if (subject) list = list.filter(m => m.subject === subject);
  if (type && type !== 'all') list = list.filter(m => m.type === type);
  if (search) {
    const q = search.toLowerCase();
    list = list.filter(m => m.title.toLowerCase().includes(q) || m.subject.toLowerCase().includes(q) || m.description.toLowerCase().includes(q) || m.class.toLowerCase().includes(q) || (m.tags && m.tags.join(' ').toLowerCase().includes(q)));
  }
  res.json(list.map(({ file, ...safe }) => safe));
});

// GET single material
app.get('/api/materials/:id', (req, res) => {
  const mat = schoolMaterials.get(req.params.id);
  if (!mat) return res.status(404).json({ error: 'Material not found' });
  const { file, ...safe } = mat;
  res.json(safe);
});

// POST create material (admin, with optional file)
app.post('/api/admin/materials', upload.single('file'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const { level, class: cls, subject, title, type, term, price, description, tags, pages } = req.body;
  if (!title || !level || !cls) return res.status(400).json({ error: 'Title, level and class are required' });
  const mat = {
    id: `mat_${uuidv4().slice(0,8)}`,
    level, class: cls, subject: subject || 'General',
    title, type: type || 'notes', term: term || 'All Terms',
    price: parseInt(price) || 0,
    description: description || '',
    tags: tags ? tags.split(',').map(t => t.trim()).filter(Boolean) : [],
    pages: parseInt(pages) || 0,
    active: true,
    file: req.file ? `uploads/past-questions/${req.file.filename}` : null,
    downloads: 0,
    uploadedAt: new Date().toISOString()
  };
  schoolMaterials.set(mat.id, mat);
  const { file, ...safe } = mat;
  res.json({ success: true, material: safe });
});

// PUT update material (admin)
app.put('/api/admin/materials/:id', upload.single('file'), (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const mat = schoolMaterials.get(req.params.id);
  if (!mat) return res.status(404).json({ error: 'Not found' });
  const updates = { ...req.body };
  if (updates.price) updates.price = parseInt(updates.price);
  if (updates.pages) updates.pages = parseInt(updates.pages);
  if (updates.tags && typeof updates.tags === 'string') updates.tags = updates.tags.split(',').map(t => t.trim()).filter(Boolean);
  if (updates.active !== undefined) updates.active = updates.active === 'true' || updates.active === true;
  if (req.file) updates.file = `uploads/past-questions/${req.file.filename}`;
  schoolMaterials.set(req.params.id, { ...mat, ...updates });
  const { file, ...safe } = schoolMaterials.get(req.params.id);
  res.json({ success: true, material: safe });
});

// DELETE material (admin)
app.delete('/api/admin/materials/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  if (!schoolMaterials.has(req.params.id)) return res.status(404).json({ error: 'Not found' });
  schoolMaterials.delete(req.params.id);
  res.json({ success: true });
});

// GET all materials for admin
app.get('/api/admin/materials', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ total: schoolMaterials.size, materials: [...schoolMaterials.values()].map(({ file, ...safe }) => safe) });
});

// GET download material (requires purchase / auth)
app.get('/api/materials/:id/download', (req, res) => {
  const mat = schoolMaterials.get(req.params.id);
  if (!mat) return res.status(404).json({ error: 'Material not found' });
  mat.downloads++;
  if (!mat.file) return res.json({ message: 'Download ready (demo)', title: mat.title });
  const fp = path.join(__dirname, mat.file);
  if (!fs.existsSync(fp)) return res.json({ message: 'File not yet uploaded', title: mat.title });
  res.download(fp, `${mat.title}.pdf`);
});

// ─── JOBS STORE ───────────────────────────────────────────────────────────────
const jobs = new Map();
const jobApplications = new Map();

// Seed sample jobs
const sampleJobs = [
  { id:'job_001', title:'Frontend Developer', company:'EduVault Nigeria', location:'Lagos (Remote)', type:'Full-time', category:'Technology', salary:'₦150,000 – ₦250,000/month', description:'We are looking for a talented Frontend Developer to join our growing team. You will build and maintain our web platform used by thousands of Nigerian students.', requirements:['2+ years React/Vue experience','HTML, CSS, JavaScript proficiency','Responsive design skills','Git version control'], benefits:['Remote work','Health insurance','Annual bonus','Training budget'], deadline:'2025-09-30', posted:new Date().toISOString(), active:true, applicants:0 },
  { id:'job_002', title:'Mathematics Tutor (Content Creator)', company:'EduVault Nigeria', location:'Nationwide (Remote)', type:'Part-time', category:'Education', salary:'₦60,000 – ₦100,000/month', description:'Create engaging video lessons and study notes for WAEC and JAMB Mathematics. Help thousands of Nigerian students excel in their examinations.', requirements:['B.Sc. or HND in Mathematics or related field','Teaching experience (secondary level)','Good communication skills','Ability to create digital content'], benefits:['Flexible hours','Per-content payment','Royalties on popular content','Free Premium account'], deadline:'2025-10-15', posted:new Date().toISOString(), active:true, applicants:0 },
  { id:'job_003', title:'Customer Support Officer', company:'EduVault Nigeria', location:'Abuja / Remote', type:'Full-time', category:'Operations', salary:'₦80,000 – ₦120,000/month', description:'Handle student inquiries, resolve payment issues, and provide excellent support via WhatsApp, email, and live chat. Be the friendly face of EduVault.', requirements:['OND/HND/BSc in any discipline','Excellent written and verbal communication','Customer service experience is an advantage','Proficiency with WhatsApp Business'], benefits:['Health insurance','Transport allowance','13th month salary','Career growth'], deadline:'2025-09-25', posted:new Date().toISOString(), active:true, applicants:0 },
];
sampleJobs.forEach(j => jobs.set(j.id, j));

// GET all jobs (public)
app.get('/api/jobs', (req, res) => {
  const { category, type, search } = req.query;
  let list = [...jobs.values()].filter(j => j.active);
  if (category && category !== 'all') list = list.filter(j => j.category === category);
  if (type && type !== 'all') list = list.filter(j => j.type === type);
  if (search) { const q = search.toLowerCase(); list = list.filter(j => j.title.toLowerCase().includes(q) || j.company.toLowerCase().includes(q) || j.description.toLowerCase().includes(q)); }
  res.json(list.map(j => ({ ...j, applicationCount: [...jobApplications.values()].filter(a => a.jobId === j.id).length })));
});

// GET single job
app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ ...job, applicationCount: [...jobApplications.values()].filter(a => a.jobId === job.id).length });
});

// POST apply for a job (public — no auth required)
app.post('/api/jobs/:id/apply', upload.single('cv'), async (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (!job.active) return res.status(400).json({ error: 'This job is no longer accepting applications' });

  const { name, email, phone, coverLetter } = req.body;
  if (!name || !email) return res.status(400).json({ error: 'Name and email are required' });

  // Check duplicate
  const duplicate = [...jobApplications.values()].find(a => a.jobId === req.params.id && a.email.toLowerCase() === email.toLowerCase());
  if (duplicate) return res.status(409).json({ error: 'You have already applied for this job' });

  const application = {
    id: `app_${uuidv4().slice(0,8)}`,
    jobId: req.params.id,
    jobTitle: job.title,
    company: job.company,
    name, email, phone: phone || '',
    coverLetter: coverLetter || '',
    cvPath: req.file ? `uploads/cvs/${req.file.filename}` : null,
    cvName: req.file ? req.file.originalname : null,
    status: 'pending',
    appliedAt: new Date().toISOString()
  };
  jobApplications.set(application.id, application);

  // Send confirmation email
  try { await sendJobConfirmEmail(application, job); } catch {}

  res.json({ success: true, message: 'Application submitted successfully!', applicationId: application.id });
});

// ── ADMIN JOB ROUTES ──────────────────────────────────────────────────────────

// GET all jobs including inactive (admin)
app.get('/api/admin/jobs', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const list = [...jobs.values()].map(j => ({ ...j, applicationCount: [...jobApplications.values()].filter(a => a.jobId === j.id).length }));
  res.json({ total: list.length, jobs: list });
});

// POST create job (admin)
app.post('/api/admin/jobs', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const { title, company, location, type, category, salary, description, requirements, benefits, deadline } = req.body;
  if (!title) return res.status(400).json({ error: 'Job title is required' });
  const job = {
    id: `job_${uuidv4().slice(0,8)}`,
    title, company: company || 'EduVault Nigeria', location: location || 'Remote',
    type: type || 'Full-time', category: category || 'General',
    salary: salary || 'Competitive', description: description || '',
    requirements: Array.isArray(requirements) ? requirements : (requirements || '').split('\n').filter(Boolean),
    benefits: Array.isArray(benefits) ? benefits : (benefits || '').split('\n').filter(Boolean),
    deadline: deadline || '', posted: new Date().toISOString(), active: true, applicants: 0
  };
  jobs.set(job.id, job);
  res.json({ success: true, job });
});

// PUT update job (admin)
app.put('/api/admin/jobs/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const updates = { ...req.body };
  if (typeof updates.requirements === 'string') updates.requirements = updates.requirements.split('\n').filter(Boolean);
  if (typeof updates.benefits === 'string') updates.benefits = updates.benefits.split('\n').filter(Boolean);
  jobs.set(req.params.id, { ...job, ...updates });
  res.json({ success: true, job: jobs.get(req.params.id) });
});

// DELETE job (admin)
app.delete('/api/admin/jobs/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  if (!jobs.has(req.params.id)) return res.status(404).json({ error: 'Not found' });
  jobs.delete(req.params.id);
  res.json({ success: true });
});

// GET applications for a job (admin)
app.get('/api/admin/jobs/:id/applications', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const apps = [...jobApplications.values()].filter(a => a.jobId === req.params.id);
  res.json({ total: apps.length, applications: apps });
});

// GET all applications (admin)
app.get('/api/admin/applications', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  res.json({ total: jobApplications.size, applications: [...jobApplications.values()] });
});

// PATCH update application status (admin)
app.patch('/api/admin/applications/:id', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  const app = jobApplications.get(req.params.id);
  if (!app) return res.status(404).json({ error: 'Application not found' });
  jobApplications.set(req.params.id, { ...app, status: req.body.status || app.status });
  res.json({ success: true });
});

// ─── ADMIN STATS ──────────────────────────────────────────────────────────────
app.get('/api/admin/stats', (req, res) => {
  const pw = req.headers['x-admin-password'];
  if (pw && pw !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Unauthorized' });
  res.json({
    totalProducts: products.length,
    completedOrders: completedOrders.size,
    pendingOrders: pendingOrders.size,
    totalUsers: users.size,
    totalSchools: schools.size,
    totalPapers: schoolPapers.size,
    totalJobs: jobs.size,
    totalApplications: jobApplications.size,
    totalMaterials: schoolMaterials.size,
    totalTeachers: teachers.size,
    pendingSubmissions: [...teacherSubmissions.values()].filter(s => s.status === 'pending').length,
    totalSecondaryMaterials: secMaterials.size
  });
});

// ─── EMAIL HELPER ─────────────────────────────────────────────────────────────
async function sendJobConfirmEmail(application, job) {
  if (!process.env.EMAIL_USER) return;
  const transporter = nodemailer.createTransport({ host: process.env.EMAIL_HOST || 'smtp.gmail.com', port: 587, secure: false, auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS } });
  await transporter.sendMail({
    from: `"EduVault Careers" <${process.env.EMAIL_USER}>`,
    to: application.email,
    subject: `Application Received — ${job.title} at ${job.company}`,
    html: `<div style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;background:#0f2044;color:#e8e4da;padding:40px;border-radius:12px">
      <img src="https://your-domain.com/images/logo-nav.png" alt="EduVault" style="height:36px;margin-bottom:20px;filter:brightness(0) invert(1)"/>
      <h2 style="color:#93c5fd">Application Received!</h2>
      <p style="color:#94a3b8;margin:8px 0 24px">Thank you for applying. We'll review your application and be in touch soon.</p>
      <div style="background:#1a3a6e;padding:20px;border-radius:8px;border-left:4px solid #3b82f6">
        <div style="font-weight:700;font-size:16px">${job.title}</div>
        <div style="color:#94a3b8;margin-top:4px">${job.company} · ${job.location}</div>
        <div style="color:#94a3b8;margin-top:4px;font-size:13px">Application ID: ${application.id}</div>
      </div>
      <p style="color:#94a3b8;font-size:13px;margin-top:24px">Questions? WhatsApp: 08104037766</p>
    </div>`
  });
}

// ─── EMAIL HELPER ─────────────────────────────────────────────────────────────
async function sendDownloadEmail(order) {
  if (!process.env.EMAIL_USER) return;
  const transporter = nodemailer.createTransport({ host: process.env.EMAIL_HOST || 'smtp.gmail.com', port: 587, secure: false, auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS } });
  const downloadUrl = `${process.env.BASE_URL || 'http://localhost:3000'}/api/download/${order.reference}`;
  await transporter.sendMail({
    from: `"${process.env.STORE_NAME || 'EduVault'}" <${process.env.EMAIL_USER}>`,
    to: order.email,
    subject: `Your Download is Ready — ${order.productTitle}`,
    html: `<div style="font-family:Inter,sans-serif;max-width:600px;margin:0 auto;background:#0f2044;color:#e8e4da;padding:40px;border-radius:12px"><h1 style="color:#93c5fd;font-size:28px;margin-bottom:8px">EduVault</h1><p style="color:#94a3b8;margin-bottom:30px">Powered by ZAI NOVA LTD</p><hr style="border-color:#1d4ed8;margin-bottom:30px"/><h2>Hello ${order.name},</h2><p>Your payment of ₦${(order.amount/100).toLocaleString()} was successful.</p><div style="background:#1a3a6e;padding:20px;border-radius:8px;margin:24px 0;border-left:4px solid #3b82f6"><strong>${order.productTitle}</strong><p style="margin:4px 0;color:#94a3b8">Ref: ${order.reference}</p></div><a href="${downloadUrl}" style="display:inline-block;background:#1d4ed8;color:white;padding:14px 32px;border-radius:6px;text-decoration:none;font-weight:bold;font-size:16px">Download Your File →</a><p style="color:#94a3b8;font-size:13px;margin-top:30px">This link is unique to your order. Questions? WhatsApp: 08104037766</p></div>`
  });
}

// ─── START SERVER ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚀 EduVault running on port ${PORT}`);
  console.log(`   http://localhost:${PORT}`);
  console.log(`   Admin: http://localhost:${PORT}/admin.html`);
});
