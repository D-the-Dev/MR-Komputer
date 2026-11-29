# MR-Komputer Backend (Decision Support System Rakit PC)

FastAPI-based backend for the MR-Komputer (Mending Rakit Komputer) PC Component Decision Support System (DSS).

## Fitur Utama

1. **Power Ceiling Calculation Module (`PowerManager`)**:
   - Menghitung batas aman daya listrik rumah tangga berdasarkan kapasitas meteran (450W, 900W, 1300W, 2200W, dll).
   - Memotong 40% daya jika terdapat peralatan elektronik berat (AC, Kulkas Besar, Water Heater) atau 30% pada kondisi normal.
   - Validasi ketat kapasitas PSU (TDP total + buffer 30%) untuk menjamin MCB listrik tidak anjlok saat peak load.

2. **Hardware Compatibility Engine (`CompatibilityEngine`)**:
   - Soket CPU & Motherboard (AM5, AM4, LGA1700, LGA1200, LGA1151).
   - Generasi Memori RAM vs Motherboard (DDR4 vs DDR5).
   - Dimensi fisik: Panjang kartu grafis (GPU) vs clearance casing.
   - Form factor motherboard (ATX, Micro ATX, Mini ITX) vs tipe casing.
   - Disipasi daya CPU Cooler (TDP rating) vs CPU TDP.
   - Kompatibilitas radiator pendingin cair (AIO 240mm/360mm) dengan casing.

3. **Budget Optimizer (`BudgetOptimizer`)**:
   - Alokasi anggaran berbobot dinamis berdasarkan tujuan penggunaan (`gaming`, `editing`, `office`).
   - Penyeleksian komponen terbaik berbasis skor performa per harga dalam batas anggaran.

4. **Recommendation Engine (`RecommendationEngine`)**:
   - Orkestrasi alur inferensi Fase 2 secara penuh.
   - Penjelasan teknis komprehensif dalam Bahasa Indonesia untuk setiap komponen terpilih.
   - Aturan keamanan: Jika anggaran melampaui batas, sistem mendowngrade GPU/CPU terlebih dahulu dan **TIDAK PERNAH mendowngrade kapasitas/keamanan PSU**.

5. **Katalog Komponen & Pencarian (`routers/components.py`)**:
   - Paginasi, pencarian teks bebas, dan filter spesifikasi teknis untuk 10 kategori komponen PC.
   - Global search lintas kategori.

6. **Diagnosis Mandiri (`/api/diagnose`)**:
   - Pengujian kompatibilitas dan kelistrikan untuk konfigurasi rakitan yang ditentukan sendiri oleh pengguna.

7. **Template Rakitan Cepat (`routers/templates.py`)**:
   - 5 paket rakitan PC teruji untuk berbagai profil daya rumah dan kebutuhan.

8. **Admin Dashboard & Keamanan (`routers/admin.py` & `auth/auth_handler.py`)**:
   - Autentikasi JWT (JSON Web Token) dengan enkripsi bcrypt.
   - Akses CRUD untuk seluruh komponen dan template.

---

## Struktur Folder

```
f:\Coding\MR-Komputer\backend\
├── main.py                    # Entry point aplikasi FastAPI & lifespan
├── requirements.txt           # Dependensi Python
├── database.py               # Koneksi & session SQLite (mr_komputer.db)
├── models.py                 # Skema tabel SQLAlchemy ORM
├── schemas.py                # Skema validasi Pydantic request & response
├── seed_data.py              # Parser CSV & seeder database otomatis
├── routers/
│   ├── __init__.py
│   ├── components.py         # Endpoint katalog & pencarian komponen
│   ├── recommendation.py    # Endpoint DSS rekomendasi & diagnosis
│   ├── templates.py          # Endpoint template rakitan cepat
│   └── admin.py              # Endpoint autentikasi admin & CRUD komponen/template
├── services/
│   ├── __init__.py
│   ├── power_manager.py      # Modul kalkulasi power ceiling & validasi PSU
│   ├── compatibility.py      # Engine aturan kompatibilitas perangkat keras
│   ├── optimizer.py          # Alokasi prioritas anggaran & pemilihan terbaik
│   └── recommendation_engine.py # Engine inferensi utama pengambil keputusan
└── auth/
    ├── __init__.py
    └── auth_handler.py       # Handler JWT & hashing password
```

---

## Cara Menjalankan Backend

### 1. Instalasi Dependensi
```bash
cd f:\Coding\MR-Komputer\backend
pip install -r requirements.txt
```

### 2. Menjalankan Server Uvicorn
```bash
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Aplikasi akan otomatis menginisialisasi basis data SQLite (`mr_komputer.db`) dan melakukan seeding data dari file CSV di `pc-part-dataset-main/data/csv/` saat pertama kali dijalankan.

### 3. Dokumentasi Interaktif (Swagger UI)
Akses browser pada:
- Swagger UI: `http://localhost:8000/docs`
- ReDoc: `http://localhost:8000/redoc`

---

## Kredensial Default Admin
- **Username**: `admin`
- **Password**: `admin123`
