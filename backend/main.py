import os
from fastapi import FastAPI, Query, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pathlib import Path
from backend.parser import parse_ods

app = FastAPI(title="Hospital Patient Census Calculator")

# CORS Middleware for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ODS File Path
ODS_PATH = Path(__file__).parent.parent / "Cutoffs.ods"

def get_sheet_data():
    try:
        return parse_ods(ODS_PATH)
    except Exception as e:
        return {"error": f"Failed to parse ODS: {str(e)}", "sheet1": {}, "sheet2": {}}

@app.get("/api/data")
def get_raw_data():
    """Returns the parsed data from the spreadsheet dynamically."""
    return get_sheet_data()

def get_normal_assignment(census: int, n_providers: int):
    q = census // n_providers
    r = census % n_providers
    
    assignment = {}
    for idx in range(n_providers):
        provider_letter = chr(ord('A') + idx)
        assignment[provider_letter] = q + 1 if idx < r else q
    return assignment

def get_inadequate_assignment(census: int, n_providers: int):
    # If census <= 17 * N, it is normal assignment (no 25s)
    if census <= 17 * n_providers:
        return get_normal_assignment(census, n_providers)
        
    # Find the smallest k >= 1 such that (census - 25*k) / (n_providers - k) <= 18
    selected_k = None
    for k in range(1, n_providers):
        remaining_census = census - 25 * k
        remaining_providers = n_providers - k
        if remaining_census >= 0:
            avg_remaining = remaining_census / remaining_providers
            if avg_remaining <= 18.0:
                selected_k = k
                break
                
    if selected_k is None:
        selected_k = n_providers - 1
        
    assignment = {}
    # First k providers get 25
    for idx in range(selected_k):
        provider_letter = chr(ord('A') + idx)
        assignment[provider_letter] = 25
        
    # The remaining providers share the rest
    remaining_census = census - 25 * selected_k
    remaining_providers = n_providers - selected_k
    
    q = remaining_census // remaining_providers
    r = remaining_census % remaining_providers
    
    for idx in range(remaining_providers):
        provider_letter = chr(ord('A') + selected_k + idx)
        assignment[provider_letter] = q + 1 if idx < r else q
        
    return assignment

@app.get("/api/calculate")
def calculate(
    census: int = Query(..., description="Hospital patient census"),
    providers: int = Query(..., description="Number of providers available"),
    mode: str = Query("automatic", description="Calculation mode: automatic, normal, inadequate")
):
    if providers < 5 or providers > 8:
        raise HTTPException(status_code=400, detail="Number of providers must be between 5 and 8")
    if census < 0:
        raise HTTPException(status_code=400, detail="Census cannot be negative")

    # Clean Mode input
    mode = mode.lower()
    if mode not in ["automatic", "normal", "inadequate"]:
        mode = "automatic"

    # Load sheet data dynamically
    sheet_data = get_sheet_data()
    
    # Try sheet lookup
    result = None
    source = "computed"
    sheet_name = None
    
    # Determine which sheet would match under automatic mode
    resolved_mode = mode
    if mode == "automatic":
        # Under automatic, determine if we are inadequate
        # Staffing is adequate if census does not exceed the normal capacity limits.
        # Otherwise, inadequacy triggers.
        is_normal = False
        if providers == 5 and census <= 85:
            is_normal = True
        elif providers == 6 and census <= 104:
            is_normal = True
        elif providers == 7 and census <= 125:
            is_normal = True
        elif providers == 8 and census <= 140:
            is_normal = True
            
        resolved_mode = "normal" if is_normal else "inadequate"

    # Look up in sheet first
    if resolved_mode == "normal" and "sheet2" in sheet_data:
        census_key = str(census)
        if census_key in sheet_data["sheet2"]:
            sheet_assign = sheet_data["sheet2"][census_key]
            # Check active count in sheet
            active_sheet_providers = len([p for p, v in sheet_assign.items() if v is not None and v != ""])
            if active_sheet_providers == providers:
                result = sheet_assign
                source = "sheet"
                sheet_name = "Sheet2 (6-8 Providers)"
                
    elif resolved_mode == "inadequate" and "sheet1" in sheet_data:
        census_key = str(census)
        if census_key in sheet_data["sheet1"] and providers == 6:
            result = sheet_data["sheet1"][census_key]
            source = "sheet"
            sheet_name = "Sheet1 (Inadequate Providers)"

    # Step 2: Fall back to mathematical calculations if no sheet match is found
    if result is None:
        if resolved_mode == "normal":
            result = get_normal_assignment(census, providers)
            sheet_name = "Computed (Normal Allocation)"
        else:
            result = get_inadequate_assignment(census, providers)
            sheet_name = "Computed (Inadequate Allocation)"

    # Format result to include all providers from A to H (setting inactive to 0 or null)
    formatted_assignment = {}
    for idx in range(8):
        provider_letter = chr(ord('A') + idx)
        if idx < providers:
            formatted_assignment[provider_letter] = result.get(provider_letter, 0)
        else:
            formatted_assignment[provider_letter] = None # Inactive

    # Compute extra metadata
    extra_pay_count = 0
    assigned_sum = 0
    provider_details = []
    
    for p, val in formatted_assignment.items():
        if val is not None:
            # Handle parsing from sheet
            try:
                val = int(val)
            except (ValueError, TypeError):
                val = 0
            assigned_sum += val
            has_extra_pay = val >= 25 and resolved_mode == "inadequate"
            if has_extra_pay:
                extra_pay_count += 1
            provider_details.append({
                "id": p,
                "patients": val,
                "active": True,
                "extraPay": has_extra_pay
            })
        else:
            provider_details.append({
                "id": p,
                "patients": 0,
                "active": False,
                "extraPay": False
            })

    return {
        "census": census,
        "providers": providers,
        "mode": resolved_mode,
        "source": source,
        "sheetName": sheet_name,
        "assignment": formatted_assignment,
        "details": provider_details,
        "summary": {
            "totalCensus": census,
            "totalAssigned": assigned_sum,
            "activeProviders": providers,
            "extraPayCount": extra_pay_count,
            "hasDiscrepancy": assigned_sum != census
        }
    }

# Serve static frontend files
FRONTEND_DIR = Path(__file__).parent.parent / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="static")
