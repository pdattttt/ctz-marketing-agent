import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  mapRowToProduct,
  parseExcelBuffer,
  parseProductText,
  repairMojibake,
} from "../scripts/product-parser.mjs";

describe("Product Intake Agent parser", () => {
  it("maps Vietnamese spreadsheet headers into CTZ product fields", () => {
    const product = mapRowToProduct({
      "Tên sản phẩm": "CT Root Prime",
      "Mã sản phẩm": "ROOT-001",
      "Nhóm": "Phân bón lá",
      "Thành phần": "Amino acid, vi lượng",
      "Công dụng": "Hỗ trợ sinh trưởng rễ",
      "Cảnh báo": "Đọc kỹ nhãn trước khi sử dụng",
    });

    expect(product).toMatchObject({
      name: "CT Root Prime",
      sku: "ROOT-001",
      category: "Phân bón lá",
      activeIngredients: "Amino acid, vi lượng",
      missingFields: [],
    });
    expect(product.approvedClaims).toContain("Hỗ trợ sinh trưởng rễ");
    expect(product.warnings).toContain("Đọc kỹ nhãn trước khi sử dụng");
  });

  it("repairs common UTF-8 mojibake in headers and values", () => {
    expect(repairMojibake("TÃªn sáº£n pháº©m")).toBe("Tên sản phẩm");
    const product = mapRowToProduct({
      "TÃªn sáº£n pháº©m": "PhÃ¢n bÃ³n lÃ¡ CT",
      "MÃ£ sáº£n pháº©m": "LEAF-001",
      "CÃ´ng dá»¥ng": "Há»— trá»£ chÄƒm sÃ³c lÃ¡",
    });

    expect(product.name).toBe("Phân bón lá CT");
    expect(product.sku).toBe("LEAF-001");
    expect(product.approvedClaims).toContain("Hỗ trợ chăm sóc lá");
  });

  it("extracts multiple products from an Excel workbook buffer", () => {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.json_to_sheet([
      { "Tên sản phẩm": "CT Green Shield", SKU: "GREEN-001", "Công dụng": "Hỗ trợ chăm sóc lá" },
      { "Tên sản phẩm": "CT Revive Amino", SKU: "AMINO-001", "Công dụng": "Bổ sung dinh dưỡng qua lá" },
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "Products");
    const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

    const products = parseExcelBuffer(buffer);
    expect(products).toHaveLength(2);
    expect(products[0]).toEqual(expect.objectContaining({ name: "CT Green Shield", sourceSheet: "Products" }));
  });

  it("parses a labeled Word-like text dossier", () => {
    const [product] = parseProductText(`
      CT Shield 500
      SKU: SHIELD-500
      Nhóm sản phẩm: Thuốc BVTV
      Thành phần: Hoạt chất thử nghiệm
      Công dụng: Hỗ trợ bảo vệ cây trồng theo hướng dẫn
      Cảnh báo: Mang bảo hộ khi sử dụng
    `);

    expect(product).toEqual(expect.objectContaining({
      name: "CT Shield 500",
      sku: "SHIELD-500",
      category: "Thuốc BVTV",
      activeIngredients: "Hoạt chất thử nghiệm",
      missingFields: [],
    }));
    expect(product.approvedClaims).toContain("Hỗ trợ bảo vệ cây trồng theo hướng dẫn");
  });
});
