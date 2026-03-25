# EduVault — E-Book & Exam Past Questions Store

A full-stack e-commerce site for selling PDF e-books and exam past question papers, built for the Nigerian market with **Paystack** payment integration.

---

## 🚀 Quick Start (Local)

```bash
# 1. Install dependencies
npm install

# 2. Set up environment
cp .env.example .env
# Edit .env with your Paystack keys and email settings

# 3. Start server
npm start
# → http://localhost:3000
```

---

## 📁 Project Structure

```
ebook-store/
├── server.js          # Express backend (API + Paystack + email)
├── package.json
├── .env.example       # Copy to .env and fill in your keys
├── products/          # ← Put your actual PDF files here
│   └── *.pdf
└── public/
    ├── index.html     # Storefront
    └── success.html   # Post-payment success page
```

---

## 🔑 Environment Variables (.env)

| Variable | Description |
|---|---|
| `PAYSTACK_SECRET_KEY` | From Paystack dashboard (Settings → API Keys) |
| `PAYSTACK_PUBLIC_KEY` | From Paystack dashboard |
| `EMAIL_USER` | Gmail address for sending download links |
| `EMAIL_PASS` | Gmail App Password (not your main password) |
| `BASE_URL` | Your deployed domain e.g. `https://eduvault.ng` |
| `PORT` | Server port (default: 3000) |

### Getting Gmail App Password:
1. Google Account → Security → 2-Step Verification → App Passwords
2. Create a password for "Mail"
3. Use that 16-character password as `EMAIL_PASS`

---

## 📦 Adding Your Products

Edit the `products` array in `server.js`. Each product:

```js
{
  id: 'prod_001',              // Unique ID
  title: 'WAEC Maths 2024',   // Product name
  category: 'exam',           // 'exam' or 'ebook'
  exam: 'WAEC',               // WAEC | JAMB | NECO (for exam products)
  subject: 'Mathematics',
  price: 1500,                // Amount in Naira (₦)
  currency: 'NGN',
  description: '...',
  file: 'products/waec-maths.pdf',  // Path to actual PDF
  pages: 312,
  rating: 4.8,
  reviews: 214,
  bestseller: true,
  tags: ['WAEC', 'Maths']
}
```

Then place the matching PDF in the `/products/` folder.

---

## 🌐 Deployment Options

### Option 1: Railway (Recommended — Free tier)
```bash
# Install Railway CLI
npm install -g @railway/cli

railway login
railway init
railway up

# Set environment variables in Railway dashboard
```

### Option 2: Render
1. Push code to GitHub
2. Go to render.com → New Web Service
3. Connect GitHub repo
4. Set environment variables in Render dashboard
5. Build command: `npm install`
6. Start command: `node server.js`

### Option 3: Heroku
```bash
heroku create eduvault-store
heroku config:set PAYSTACK_SECRET_KEY=sk_live_...
git push heroku main
```

### Option 4: VPS (DigitalOcean, Hetzner)
```bash
# On your server:
git clone your-repo
cd ebook-store
npm install
npm install -g pm2
pm2 start server.js --name eduvault
pm2 save
```

---

## 💳 Paystack Test Mode

For testing, use test keys (from Paystack dashboard):
```
PAYSTACK_SECRET_KEY=sk_test_...
PAYSTACK_PUBLIC_KEY=pk_test_...
```

Test card: `4084 0840 8408 4081`, Expiry: any future date, CVV: any 3 digits

---

## 📧 Customer Flow

1. Customer browses products on the storefront
2. Clicks **Buy Now** → enters name + email
3. Redirected to **Paystack** checkout
4. After successful payment → redirected to `/success.html`
5. PDF download link shown + sent to email
6. Customer downloads their file

---

## 🔧 Customizing

- **Store name**: Change `STORE_NAME` in `.env`
- **Colors**: Edit CSS variables in `public/index.html`
- **Products**: Edit the `products` array in `server.js`
- **Database**: Replace the in-memory Maps with MongoDB/PostgreSQL for production persistence

---

## ⚠ Production Checklist

- [ ] Replace test Paystack keys with live keys
- [ ] Upload actual PDF files to `/products/`
- [ ] Configure Gmail App Password for email delivery
- [ ] Set `BASE_URL` to your actual domain
- [ ] Add a proper database (MongoDB Atlas free tier works well)
- [ ] Enable HTTPS on your domain
- [ ] Set `NODE_ENV=production`
