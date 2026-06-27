# Hospital Patient Census & Provider Scheduler

A sleek, modern, glassmorphic dashboard to streamline the process of assigning patients to hospital providers (A through H) based on the patient census and available providers.

The calculator aligns with the guidelines in the `Cutoffs.ods` spreadsheet:
1. **Normal Assignment**: Distributes patients as evenly as possible.
2. **Inadequate Staffing Mode (Extra Pay)**: Triggered when there are not enough providers. It assigns some providers a load of 25 patients (the minimum for incentive extra pay), while the remaining providers share the rest of the census (with a standard load limit of 18).

---

## Architecture

This project is designed as a lightweight, containerized web application:
- **Backend (Python + FastAPI)**: Exposes endpoints for raw data retrieval (`/api/data`) and workload calculations (`/api/calculate`). It dynamically parses the `Cutoffs.ods` file, allowing host spreadsheet modifications to reflect in real-time.
- **Frontend (HTML5 + CSS3 + Vanilla ES6 JS)**: A responsive, high-performance UI using HSL tailored dark-mode variables, smooth animations, and progress bar elements.
  - **Zero latency**: The frontend contains a local copy of the mathematical engine. Drags on the census slider update calculations instantly (0ms latency).
  - **Fail-safe**: If the backend is offline, the client automatically falls back to local mathematical calculations.

---

## Local Development

### Prerequisites
- Python 3.10+

### Run Server
1. Navigate to the project directory:
   ```bash
   cd census_calc
   ```
2. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
3. Start the FastAPI server (it will serve both the API and the static frontend):
   ```bash
   python -m uvicorn backend.main:app --reload --port 8000
   ```
4. Open your browser and go to [http://localhost:8000](http://localhost:8000).

---

## Build & Deploy (Podman / Docker)

The application is containerized and ready for deployment. The ODS file is mounted read-only from the host, so modifying `Cutoffs.ods` updates the web rules instantly without rebuilding.

### Option 1: Using Podman Compose
```bash
# Start the container on port 8080
podman-compose up -d
```
Go to [http://localhost:8080](http://localhost:8080).

### Option 2: Build & Run Container Manually
```bash
# 1. Build the image
podman build -t localhost/census-calculator:latest .

# 2. Run the container mapping host port 8080 to container port 8000 and mounting Cutoffs.ods
podman run -d \
  --name census-calculator \
  -p 8080:8000 \
  -v ./Cutoffs.ods:/app/Cutoffs.ods:ro \
  --restart unless-stopped \
  localhost/census-calculator:latest
```

---

## Workload Allocation Logic

### 1. Normal Mode (Adequate Providers)
Patients are distributed as evenly as possible:
- If census is $C$ and available providers is $N$:
  - Quotient $q = \lfloor C / N \rfloor$, remainder $r = C \pmod N$.
  - The first $r$ providers receive $q + 1$ patients.
  - The remaining $N - r$ providers receive $q$ patients.

### 2. Inadequate Staffing Mode (Extra Pay)
- If the census $C \le 17 \times N$, we use **Normal Mode** (maximum load remains $\le 17$ patients).
- If the census $C > 17 \times N$:
  - We must trigger extra pay. We find the smallest number of providers $k \ge 1$ taking exactly 25 patients, such that the remaining $N - k$ providers share the remaining workload with a maximum load of $\le 18$ patients:
    $$\frac{C - 25k}{N - k} \le 18$$
  - Once $k$ is resolved:
    - The first $k$ providers are assigned $25$ patients (triggered for Extra Pay).
    - The remaining $N - k$ providers share $C - 25k$ patients as evenly as possible.
