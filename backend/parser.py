import zipfile
import xml.etree.ElementTree as ET
import json
import os
from pathlib import Path

namespaces = {
    'office': 'urn:oasis:names:tc:opendocument:xmlns:office:1.0',
    'table': 'urn:oasis:names:tc:opendocument:xmlns:table:1.0',
    'text': 'urn:oasis:names:tc:opendocument:xmlns:text:1.0',
}

def parse_ods(filename=None):
    if filename is None:
        # Resolve path relative to this script
        filename = Path(__file__).parent.parent / "Cutoffs.ods"
        if not filename.exists():
            filename = Path("Cutoffs.ods")
            
    filename = str(filename)
    if not os.path.exists(filename):
        return {"error": f"File {filename} not found"}
        
    data = {"sheet1": {}, "sheet2": {}}
    
    with zipfile.ZipFile(filename) as z:
        content = z.read('content.xml')
        root = ET.fromstring(content)
        
        tables = root.findall('.//table:table', namespaces)
        for table in tables:
            sheet_name = table.get('{urn:oasis:names:tc:opendocument:xmlns:table:1.0}name')
            if sheet_name not in ['Sheet1', 'Sheet2']:
                continue
                
            sheet_key = "sheet1" if sheet_name == 'Sheet1' else "sheet2"
            rows = table.findall('.//table:table-row', namespaces)
            
            # Find the header row to map columns to provider letters
            providers = []
            header_found = False
            
            for row in rows:
                cells = row.findall('.//table:table-cell', namespaces)
                cell_values = []
                for cell in cells:
                    repeat = cell.get('{urn:oasis:names:tc:opendocument:xmlns:table:1.0}number-columns-repeated')
                    repeat_count = int(repeat) if repeat else 1
                    
                    text_node = cell.find('.//text:p', namespaces)
                    val = text_node.text if text_node is not None else ""
                    if not val:
                        val = cell.get('{urn:oasis:names:tc:opendocument:xmlns:office:1.0}value', '')
                    
                    for _ in range(repeat_count):
                        cell_values.append(val)
                
                # Strip trailing empty cells
                while cell_values and cell_values[-1] == "":
                    cell_values.pop()
                
                if not cell_values:
                    continue
                
                # Check if this is the header row
                # Header row contains 'Census'
                if not header_found:
                    if 'Census' in cell_values:
                        census_idx = cell_values.index('Census')
                        # The providers are the columns after 'Census'
                        # e.g., ['A', 'B', 'C', 'D', 'E', 'F']
                        providers = cell_values[census_idx+1:]
                        header_found = True
                    continue
                
                # Process data row
                # The census should be a number
                census_str = cell_values[2] if len(cell_values) > 2 else ""
                if not census_str.isdigit():
                    continue
                
                census_val = int(census_str)
                assignments = {}
                
                # The assignments start at cell_values[3]
                for idx, provider_letter in enumerate(providers):
                    cell_idx = 3 + idx
                    if cell_idx < len(cell_values):
                        val = cell_values[cell_idx]
                        if val.isdigit():
                            assignments[provider_letter] = int(val)
                        elif val == "":
                            # Not assigned or empty
                            pass
                        else:
                            # Might be some float or other string
                            try:
                                assignments[provider_letter] = int(float(val))
                            except ValueError:
                                pass
                
                data[sheet_key][census_val] = assignments
                
    return data

if __name__ == "__main__":
    res = parse_ods()
    # print first few keys of each sheet to verify
    print("Sheet1 census counts parsed:", list(res.get("sheet1", {}).keys()))
    print("Sheet2 census counts parsed:", list(res.get("sheet2", {}).keys()))
