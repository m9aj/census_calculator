import json
from parser import parse_ods

def get_normal_assignment(census, n_providers):
    # Distribute census among n_providers as evenly as possible
    q = census // n_providers
    r = census % n_providers
    
    assignment = {}
    for idx in range(n_providers):
        provider_letter = chr(ord('A') + idx)
        assignment[provider_letter] = q + 1 if idx < r else q
    return assignment

def get_inadequate_assignment(census, n_providers):
    # If census <= 17 * N, it is normal assignment (no 25s)
    if census <= 17 * n_providers:
        return get_normal_assignment(census, n_providers)
        
    # Otherwise, we need k >= 1 providers to take 25.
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
                
    # If no such k is found, all except one get 25, and the last gets the rest (or all get 25)
    if selected_k is None:
        selected_k = n_providers - 1
        
    assignment = {}
    # First k providers get 25
    for idx in range(selected_k):
        provider_letter = chr(ord('A') + idx)
        assignment[provider_letter] = 25
        
    # The remaining n_providers - k providers share the rest
    remaining_census = census - 25 * selected_k
    remaining_providers = n_providers - selected_k
    
    q = remaining_census // remaining_providers
    r = remaining_census % remaining_providers
    
    for idx in range(remaining_providers):
        provider_letter = chr(ord('A') + selected_k + idx)
        assignment[provider_letter] = q + 1 if idx < r else q
        
    return assignment

def test():
    data = parse_ods()
    
    # Verify Sheet1 (Inadequate, 6 providers)
    sheet1_mismatches = []
    for census, sheet_assign in data['sheet1'].items():
        math_assign = get_inadequate_assignment(census, 6)
        # compare
        if math_assign != sheet_assign:
            sheet1_mismatches.append((census, sheet_assign, math_assign))
            
    print(f"Sheet1 mismatches: {len(sheet1_mismatches)}")
    for c, sa, ma in sheet1_mismatches:
        print(f"Census {c}: Sheet: {sa} vs Math: {ma}")
        
    # Verify Sheet2 (Normal, varying providers 6-8)
    sheet2_mismatches = []
    for census, sheet_assign in data['sheet2'].items():
        # count providers in sheet_assign (active ones are non-zero/non-empty)
        # In Sheet2:
        # 100-104: 6 providers
        # 105-125: 7 providers
        # 126-140: 8 providers
        if census <= 104:
            n_prov = 6
        elif census <= 125:
            n_prov = 7
        else:
            n_prov = 8
            
        math_assign = get_normal_assignment(census, n_prov)
        if math_assign != sheet_assign:
            sheet2_mismatches.append((census, sheet_assign, math_assign))
            
    print(f"Sheet2 mismatches: {len(sheet2_mismatches)}")
    for c, sa, ma in sheet2_mismatches:
        print(f"Census {c}: Sheet: {sa} vs Math: {ma}")

if __name__ == "__main__":
    test()
