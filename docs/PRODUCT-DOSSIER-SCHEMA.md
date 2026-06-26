# Chuẩn thư mục sản phẩm CTZ

Mỗi sản phẩm nằm tại:

```text
public/data/products/<product-id>/
├── product.json
├── packshot.png
├── logo.svg
└── documents/
    ├── label.pdf
    └── technical-sheet.pdf
```

`product.json` tối thiểu:

```json
{
  "id": "unique-product-id",
  "sku": "SKU-001",
  "name": "Tên sản phẩm",
  "category": "Nhóm sản phẩm",
  "audience": ["Nhóm khách hàng"],
  "activeIngredients": "Thông tin chính thức",
  "approvedClaims": ["Tuyên bố được phép sử dụng"],
  "forbiddenClaims": ["Tuyên bố không được sử dụng"],
  "usageInstructions": "Cách dùng đã duyệt",
  "warnings": ["Cảnh báo bắt buộc"],
  "preHarvestInterval": "Thời gian cách ly nếu áp dụng",
  "hashtags": ["#ThuongHieu"],
  "status": "approved",
  "mode": "existing_product",
  "version": 3,
  "syncStatus": "synced",
  "approvedBy": "Người/bộ phận duyệt",
  "approvedAt": "2026-06-23T00:00:00.000Z",
  "assets": {
    "packshot": "/data/products/id/packshot.png",
    "logo": "/data/products/id/logo.svg",
    "technicalDocument": "/data/products/id/documents/technical-sheet.pdf"
  }
}
```

Giá trị `status`: `draft`, `technical_reviewed`, `approved`, `expired`.

Giá trị `mode`: `new_product`, `existing_product`.

Gói export/import có thêm `schemaVersion`, `exportedAt`, `assets` manifest và `checksum`.
Không sửa trực tiếp trường checksum.

Chỉ `approved` có `approvedClaims`, `approvedBy` và `approvedAt` hợp lệ mới được dùng
để tạo nội dung có khả năng xuất bản.
