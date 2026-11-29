# MR-Komputer — Sistem Pendukung Keputusan Rakit PC

> **Mending Rakit Komputer** — Sistem berbasis web yang membantu pengguna merakit PC impian mereka dengan mempertimbangkan kompatibilitas, kelistrikan, dan anggaran.

## Arsitektur Sistem

```mermaid
graph TD
    subgraph Frontend["Frontend (React + Vite)"]
        A["Home Page"] --> B["Builder Wizard"]
        A --> C["Katalog Komponen"]
        A --> D["Template Cepat"]
        B --> E["Result / Rekomendasi"]
        F["Admin Login"] --> G["Admin Dashboard"]
    end

    subgraph Backend["Backend (FastAPI + SQLite)"]
        H["API Router"] --> I["Power Manager"]
        H --> J["Compatibility Engine"]
        H --> K["Budget Optimizer"]
        I & J & K --> L["Recommendation Engine"]
        H --> M["Admin Auth (JWT)"]
    end

    subgraph Data["Data Layer"]
        N["SQLite Database"]
        O["CSV Dataset (10 kategori)"]
    end

    Frontend -->|"HTTP/REST"| Backend
    Backend --> Data
    O -->|"Seed Script"| N
```

## Cara Menjalankan

### Backend (FastAPI)

```bash
cd backend
pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```

> Saat pertama kali dijalankan, database akan otomatis di-seed dari dataset CSV.

API docs tersedia di: `http://localhost:8000/docs`

### Frontend (React)

```bash
cd frontend
npm install
npm run dev
```

Frontend akan berjalan di: `http://localhost:5173`

## Struktur Proyek

```
MR-Komputer/
├── backend/
│   ├── main.py                         # Entry point FastAPI
│   ├── database.py                     # SQLAlchemy + SQLite setup
│   ├── models.py                       # 12 ORM models
│   ├── schemas.py                      # Pydantic validation schemas
│   ├── seed_data.py                    # CSV parser & database seeder
│   ├── requirements.txt
│   ├── auth/
│   │   └── auth_handler.py             # JWT + bcrypt authentication
│   ├── services/
│   │   ├── power_manager.py            # Power ceiling calculation
│   │   ├── compatibility.py            # Hardware compatibility rules
│   │   ├── optimizer.py                # Budget allocation algorithm
│   │   └── recommendation_engine.py    # Main DSS inference engine
│   └── routers/
│       ├── components.py               # CRUD & search endpoints
│       ├── recommendation.py           # DSS recommendation endpoint
│       ├── templates.py                # Quick template endpoints
│       └── admin.py                    # Admin management endpoints
├── frontend/
│   └── src/
│       ├── api/api.js                  # Axios API layer
│       ├── context/AuthContext.jsx      # Admin auth state
│       ├── components/                  # 7 reusable components
│       │   ├── Navbar, Footer, SearchBar
│       │   ├── ComponentCard, DiagnosisCard
│       │   └── PowerIndicator, BudgetBar
│       └── pages/                       # 8 pages
│           ├── Home, Catalog, ComponentDetail
│           ├── Builder (4-step wizard)
│           ├── Result, Templates
│           └── AdminLogin, AdminDashboard
└── pc-part-dataset-main/               # Source dataset
    └── data/csv/                        # 10 component CSV files
```

## Database Stats (Auto-seeded)

| Komponen | Jumlah Data |
|----------|-------------|
| CPU | 1,413 |
| Motherboard | 4,973 |
| Video Card (GPU) | 6,636 |
| RAM | 13,553 |
| Power Supply | 3,438 |
| Case | 6,627 |
| CPU Cooler | 2,852 |
| Storage | 6,462 |
| Wireless Card | 377 |
| Case Fan | 2,745 |
| **Total** | **~43,000+** |

## Fitur Utama

### 1. Mesin Rekomendasi DSS (6 Langkah)
1. **Power Ceiling** — Hitung batas daya aman PC berdasarkan listrik rumah
2. **Motherboard** — Pilih fondasi berdasarkan preferensi CPU & konektivitas
3. **CPU + RAM + GPU** — Pilih sesuai kompatibilitas & tujuan penggunaan
4. **PSU** — Pilih dengan buffer 30%, tidak pernah di-downgrade
5. **Storage + Cooler** — SSD NVMe untuk OS, cooler sesuai TDP CPU
6. **Case + Opsional** — Validasi clearance GPU & form factor

### 2. Compatibility Engine
- Validasi soket CPU ↔ Motherboard
- Validasi DDR4/DDR5 RAM ↔ Motherboard
- Validasi panjang GPU ↔ clearance Case
- Validasi form factor Motherboard ↔ Case
- Validasi TDP Cooler ↔ CPU

### 3. Budget Optimizer
Alokasi anggaran berbobot berdasarkan tujuan:
- **Gaming**: GPU 35%, CPU 25%, RAM 10%
- **Editing**: CPU 30%, GPU 25%, RAM 15%
- **Office**: CPU 25%, Motherboard 15%, RAM 15%

### 4. Admin Panel
- Login JWT aman (default: `admin` / `admin123`)
- CRUD komponen (update harga, spesifikasi)
- Manajemen template

## API Endpoints

| Method | Path | Deskripsi |
|--------|------|-----------|
| GET | `/api/health` | Health check |
| GET | `/api/components/{type}` | List komponen (paginasi, filter, search) |
| GET | `/api/components/{type}/{id}` | Detail komponen |
| GET | `/api/components/search?q=` | Pencarian global |
| POST | `/api/recommend` | **Rekomendasi DSS** |
| POST | `/api/diagnose` | Diagnosis kompatibilitas |
| GET | `/api/templates` | Daftar template cepat |
| POST | `/api/admin/login` | Login admin |
| PUT | `/api/admin/components/{type}/{id}` | Update komponen |

## Tech Stack

- **Backend**: Python 3.14, FastAPI, SQLAlchemy, SQLite, JWT
- **Frontend**: React 18, Vite, React Router v6, Axios, Lucide Icons
- **Design**: Dark minimalist theme, Inter font, responsive
