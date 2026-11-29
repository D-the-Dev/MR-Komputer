Untuk testing lokal, jalankan perintah berikut di terminal:

cd f:\Coding\MR-Komputer
.\start.ps1

jika error maka jalankan perintah:

powershell -ExecutionPolicy Bypass -File .\start.ps1

Buka http://localhost:5173

---

Di Komputer Lain

Prasyarat: Install Python 3.10+
(centang "Add to PATH") dan Node.js LTS

Backend:

cd MR-Komputer\backend
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000

Frontend:

cd MR-Komputer\frontend
npm install
npm run dev

--- 

cara mematikan server lokal:

cd f:\Coding\MR-Komputer
.\stop.ps1