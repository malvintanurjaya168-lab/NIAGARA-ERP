# Skema Database

Dokumen ini menjelaskan model data NIAGARA ERP. Sumber kebenaran ada di
[`prisma/schema.prisma`](../prisma/schema.prisma); SQL migrasi awal ada di
[`prisma/migrations/0_init/migration.sql`](../prisma/migrations/0_init/migration.sql).

## Ringkasan relasi

```text
companies
  1 ─── N users
  1 ─── N categories
  1 ─── N products ─── N sale_items
  1 ─── N sales ─── N sale_items
  1 ─── N stock_movements
  1 ─── N accounts ─── N accounts (parent_id, self-reference)
  1 ─── N warehouses ─── N product_stocks
  1 ─── N stock_transfers ─── N stock_transfer_items

categories 1 ─── N products        (products.category_id, ON DELETE SET NULL)
users      1 ─── N sales           (sales.cashier_id)
users      1 ─── N sales           (sales.voided_by_id, opsional)
users      1 ─── N stock_movements (stock_movements.created_by_id)
users      1 ─── N stock_transfers (stock_transfers.created_by_id)
products   1 ─── N sale_items
products   1 ─── N stock_movements
products   1 ─── N product_stocks
products   1 ─── N stock_transfer_items
warehouses 1 ─── N product_stocks  (product_stocks.warehouse_id, komposit company_id)
warehouses 1 ─── N stock_movements (stock_movements.warehouse_id, opsional)
warehouses 1 ─── N sales           (sales.warehouse_id, opsional)
warehouses 1 ─── N stock_transfers (from_warehouse_id / to_warehouse_id)
accounts   1 ─── N accounts         (accounts.parent_id → accounts, hirarki COA)
```

Semua tabel bisnis memiliki `company_id` kecuali `sale_items`; isolasi
`company_id` untuk item ditegakkan melalui `sales.company_id` dan
`products.company_id`.

## Enum

| Enum | Nilai |
| --- | --- |
| `Role` | `OWNER`, `MANAGER`, `INVENTORY_STAFF`, `CASHIER`, `FINANCE` |
| `PaymentMethod` | `CASH`, `BANK_TRANSFER`, `QRIS`, `CARD`, `E_WALLET` |
| `SaleStatus` | `COMPLETED`, `VOIDED` |
| `MovementType` | `STOCK_IN`, `STOCK_OUT`, `ADJUSTMENT`, `SALE`, `SALE_VOID`, `TRANSFER_OUT`, `TRANSFER_IN`, `PURCHASE_IN` |
| `AccountType` | `ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE` |
| `TransferStatus` | `DRAFT`, `COMPLETED`, `CANCELLED` |
| `PurchaseStatus` | `DRAFT`, `ORDERED`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELLED` |

## Tabel

### `companies`

Profil tenant. Satu baris mewakili satu usaha.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `name` | `text` | tidak | — | Nama usaha. |
| `business_type` | `text` | ya | — | Jenis usaha. |
| `address` | `text` | ya | — | Alamat. |
| `contact_email` | `text` | ya | — | Email kontak. |
| `phone` | `text` | ya | — | Telepon. |
| `currency` | `text` | tidak | `IDR` | Kode mata uang. |
| `fiscal_year_start_month` | `smallint` | tidak | `1` | Bulan awal tahun fiskal (1–12). |
| `timezone` | `text` | tidak | `Asia/Jakarta` | Zona waktu laporan. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

### `users`

Akun tim yang dapat masuk ke aplikasi. Satu pengguna terhubung ke satu
perusahaan.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `full_name` | `text` | tidak | — | Nama lengkap. |
| `email` | `text` | tidak | — | Unik global, disimpan lowercase. |
| `password_hash` | `text` | tidak | — | Hash bcrypt; tidak pernah dikirim ke klien. |
| `role` | `Role` | tidak | — | Peran RBAC. |
| `is_active` | `boolean` | tidak | `true` | Akun nonaktif tidak dapat masuk. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

### `categories`

Kategori produk per perusahaan.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `name` | `text` | tidak | — | Unik per perusahaan. |
| `description` | `text` | ya | — | Deskripsi. |
| `is_active` | `boolean` | tidak | `true` | Kategori nonaktif tidak dipakai untuk produk baru. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

### `products`

Master produk dan saldo stok saat ini.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `category_id` | `uuid` | ya | — | FK → `categories.id`, `SET NULL`. |
| `sku` | `text` | tidak | — | Unik per perusahaan. |
| `name` | `text` | tidak | — | Nama produk. |
| `unit` | `text` | tidak | `pcs` | Satuan dasar (base unit). Semua saldo stok disimpan dalam satuan ini. Hanya dapat diubah selama produk belum memiliki stok atau riwayat transaksi. |
| `purchase_price` | `decimal(18,2)` | tidak | — | HPP terkini per satuan dasar. |
| `selling_price` | `decimal(18,2)` | tidak | — | Harga jual terkini. |
| `stock_quantity` | `decimal(18,3)` | tidak | `0` | Saldo stok; tidak boleh negatif. |
| `minimum_stock` | `decimal(18,3)` | tidak | `0` | Ambang peringatan stok menipis. |
| `is_active` | `boolean` | tidak | `true` | Produk nonaktif tidak tampil di POS. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

### `sales`

Header transaksi penjualan.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `transaction_number` | `text` | tidak | — | `TRX-YYYYMMDD-NNNN`, unik per perusahaan. |
| `cashier_id` | `uuid` | tidak | — | FK → `users.id`, `RESTRICT`. |
| `payment_method` | `PaymentMethod` | tidak | — | Metode pembayaran. |
| `status` | `SaleStatus` | tidak | `COMPLETED` | `VOIDED` tidak dihitung di laporan. |
| `total_amount` | `decimal(18,2)` | tidak | — | Jumlah `subtotal` seluruh item. |
| `sold_at` | `timestamptz(6)` | tidak | `now()` | Waktu transaksi. |
| `voided_at` | `timestamptz(6)` | ya | — | Waktu pembatalan. |
| `voided_by_id` | `uuid` | ya | — | FK → `users.id`, `RESTRICT`. |
| `void_reason` | `text` | ya | — | Alasan pembatalan. |
| `client_request_id` | `text` | ya | — | Idempotency key dari POS; unik per perusahaan. |
| `warehouse_id` | `uuid` | ya | — | FK komposit `(company_id, warehouse_id)` → `warehouses(company_id, id)`, `RESTRICT`; gudang asal stok. Diisi backfill ke gudang default untuk data lama. |
| `customer_id` | `uuid` | ya | — | FK komposit `(company_id, customer_id)` → `business_partners(company_id, id)`, `RESTRICT`. Pelanggan opsional (walk-in didukung); hanya mitra `CUSTOMER`/`BOTH` aktif se-company yang boleh dipilih. |
| `customer_name_snapshot` | `text` | ya | — | Nama pelanggan saat checkout; invoice tidak berubah saat mitra diedit. |
| `customer_address_snapshot` | `text` | ya | — | Alamat pelanggan saat checkout. |
| `customer_npwp_snapshot` | `text` | ya | — | NPWP pelanggan saat checkout. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |

Catatan: PostgreSQL mengizinkan banyak nilai `NULL` pada unique index
`client_request_id`, sehingga transaksi lama tanpa idempotency key tetap sah.

### `sale_items`

Baris item transaksi dengan snapshot historis.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `sale_id` | `uuid` | tidak | — | FK → `sales.id`, `RESTRICT`. |
| `product_id` | `uuid` | tidak | — | FK → `products.id`, `RESTRICT`. |
| `product_name_snapshot` | `text` | tidak | — | Nama saat transaksi. |
| `sku_snapshot` | `text` | tidak | — | SKU saat transaksi. |
| `unit_snapshot` | `text` | tidak | — | Satuan saat transaksi. |
| `quantity` | `decimal(18,3)` | tidak | — | Kuantitas dalam satuan terpilih (`unit_snapshot`). |
| `base_quantity` | `decimal(18,3)` | tidak | — | Kuantitas ternormalisasi ke satuan dasar; dasar perhitungan stok dan COGS. Data lama di-backfill = `quantity`. |
| `conversion_factor_snapshot` | `decimal(18,6)` | tidak | `1` | Faktor konversi saat transaksi; snapshot agar perubahan satuan tidak mengubah histori. |
| `selling_price_snapshot` | `decimal(18,2)` | tidak | — | Harga jual per satuan terpilih saat transaksi. |
| `purchase_cost_snapshot` | `decimal(18,2)` | tidak | — | HPP per satuan dasar saat transaksi. |
| `subtotal` | `decimal(18,2)` | tidak | — | `quantity × selling_price_snapshot`. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |

Snapshot memastikan laporan historis tidak berubah ketika produk diubah atau
dinonaktifkan.

### `stock_movements`

Buku besar pergerakan stok yang hanya ditambah (append-only).

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `product_id` | `uuid` | tidak | — | FK → `products.id`, `RESTRICT`. |
| `movement_type` | `MovementType` | tidak | — | Jenis pergerakan. |
| `quantity_delta` | `decimal(18,3)` | tidak | — | Positif masuk, negatif keluar. |
| `previous_quantity` | `decimal(18,3)` | tidak | — | Saldo sebelum. |
| `new_quantity` | `decimal(18,3)` | tidak | — | Saldo sesudah. |
| `reason` | `text` | tidak | — | Alasan yang dapat dibaca manusia. |
| `reference_type` | `text` | ya | — | Mis. `SALE`, `SALE_VOID`, `TRANSFER`. |
| `reference_id` | `text` | ya | — | ID referensi transaksi. |
| `warehouse_id` | `uuid` | ya | — | FK komposit `(company_id, warehouse_id)` → `warehouses(company_id, id)`, `RESTRICT`; gudang tempat saldo berubah. Diisi backfill ke gudang default untuk data lama. |
| `transfer_id` | `uuid` | ya | — | FK komposit `(company_id, transfer_id)` → `stock_transfers(company_id, id)`, `RESTRICT`; terisi untuk pergerakan transfer. |
| `created_by_id` | `uuid` | tidak | — | FK → `users.id`, `RESTRICT`. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu pergerakan. |

`previous_quantity` dan `new_quantity` memungkinkan audit stok tanpa menghitung
ulang seluruh ledger. Nilainya harus konsisten:
`previous_quantity + quantity_delta = new_quantity`.

### `accounts`

Akun pada Chart of Accounts (COA), tersusun hierarki per perusahaan.
Dibuat oleh migrasi additive `20261124000000_add_accounts`.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `code` | `text` | tidak | — | Kode akun; unik per perusahaan. |
| `name` | `text` | tidak | — | Nama akun. |
| `type` | `AccountType` | tidak | — | Klasifikasi akun. |
| `parent_id` | `uuid` | ya | — | FK komposit `(company_id, parent_id)` → `accounts(company_id, id)`, `RESTRICT`; memastikan induk selalu satu perusahaan. |
| `is_postable` | `boolean` | tidak | `true` | Akun yang dapat menerima posting jurnal (idealnya hanya akun daun). |
| `is_active` | `boolean` | tidak | `true` | Akun nonaktif tidak dipakai untuk transaksi baru. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

Relasi induk–anak ditegakkan oleh foreign key komposit
`(company_id, parent_id) → accounts(company_id, id)`, sehingga akun induk
tidak mungkin berada di perusahaan lain. Semua foreign key memakai
`ON DELETE RESTRICT`; akun yang direferensikan sebagai induk (dan kelak oleh
entri jurnal) tidak dapat dihapus.

### `warehouses`

Lokasi penyimpanan per perusahaan. Dibuat oleh migrasi additive
`20261125000000_add_multi_warehouse`; setiap perusahaan mendapat satu
gudang default `Gudang Utama` melalui backfill.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `code` | `text` | tidak | — | Kode gudang; unik per perusahaan. |
| `name` | `text` | tidak | — | Nama gudang. |
| `address` | `text` | ya | — | Alamat opsional. |
| `is_active` | `boolean` | tidak | `true` | Gudang nonaktif tidak dipakai transaksi baru. |
| `is_default` | `boolean` | tidak | `false` | Gudang utama; maksimal satu per perusahaan aktif (partial unique index). |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

### `product_stocks`

Saldo stok otoritatif per produk per gudang. Dibuat oleh migrasi
`20261125000000_add_multi_warehouse`; setiap produk mendapat satu baris di
gudang default yang diisi dari `products.stock_quantity`.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `product_id` | `uuid` | tidak | — | FK komposit `(company_id, product_id)` → `products(company_id, id)`, `RESTRICT`. |
| `warehouse_id` | `uuid` | tidak | — | FK komposit `(company_id, warehouse_id)` → `warehouses(company_id, id)`, `RESTRICT`. |
| `quantity` | `decimal(18,3)` | tidak | `0` | Saldo gudang; `CHECK (quantity >= 0)`. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

Unik per `(company_id, product_id, warehouse_id)`. Ke depan, seluruh penulisan
stok wajib memperbarui `product_stocks` dan `products.stock_quantity`
( total perusahaan ) secara atomik dalam satu transaksi.

### `stock_transfers`

Header mutasi stok antar-gudang dalam satu perusahaan.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `transfer_number` | `text` | tidak | — | Nomor transfer; unik per perusahaan. |
| `from_warehouse_id` | `uuid` | tidak | — | FK komposit → `warehouses(company_id, id)`; gudang asal. |
| `to_warehouse_id` | `uuid` | tidak | — | FK komposit → `warehouses(company_id, id)`; gudang tujuan. `CHECK (from <> to)`. |
| `status` | `TransferStatus` | tidak | `DRAFT` | `DRAFT`, `COMPLETED`, `CANCELLED`. |
| `note` | `text` | ya | — | Catatan opsional. |
| `created_by_id` | `uuid` | tidak | — | FK → `users.id`, `RESTRICT`. |
| `completed_at` | `timestamptz(6)` | ya | — | Waktu penyelesaian. |
| `cancelled_at` | `timestamptz(6)` | ya | — | Waktu pembatalan. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

### `stock_transfer_items`

Baris item transfer.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `transfer_id` | `uuid` | tidak | — | FK komposit `(company_id, transfer_id)` → `stock_transfers(company_id, id)`, `RESTRICT`. |
| `product_id` | `uuid` | tidak | — | FK komposit `(company_id, product_id)` → `products(company_id, id)`, `RESTRICT`. |
| `quantity` | `decimal(18,3)` | tidak | — | Kuantitas dalam **satuan dasar**; `CHECK (quantity > 0)`. Unik per `(transfer_id, product_id)`. |
| `unit_snapshot` | `text` | ya | — | Label satuan yang dipilih saat input (deskriptif; `NULL` untuk data lama). |
| `entered_quantity` | `decimal(18,3)` | ya | — | Jumlah yang dimasukkan dalam satuan terpilih (deskriptif; `NULL` untuk data lama). |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |

### `product_units`

Satuan tambahan per produk (satuan bertingkat). `products.unit` tetap
menjadi satuan dasar; baris ini mendefinisikan satuan alternatif dengan
faktor konversi ke satuan dasar. Satuan dasar sendiri implisit (faktor 1)
dan tidak pernah disimpan di sini.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `product_id` | `uuid` | tidak | — | FK komposit `(company_id, product_id)` → `products(company_id, id)`, `RESTRICT`. |
| `unit` | `text` | tidak | — | Label satuan; unik per produk (case-insensitive). |
| `conversion_factor` | `decimal(18,6)` | tidak | — | Jumlah satuan dasar per 1 satuan ini; `CHECK (> 0)`. |
| `selling_price_override` | `decimal(18,2)` | ya | — | Harga jual per satuan ini; `NULL` = `selling_price × factor` (dibulatkan HALF_UP). |
| `is_active` | `boolean` | tidak | `true` | Satuan nonaktif tidak dapat dipakai transaksi baru. |
| `sort_order` | `smallint` | tidak | `0` | Urutan tampil. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Waktu dibuat. |
| `updated_at` | `timestamptz(6)` | tidak | — | Diperbarui aplikasi. |

Konversi: `base_quantity = entered_quantity × conversion_factor`. Hasil
harus tepat dalam 3 desimal — input yang melampaui presisi ditolak, tidak
pernah dibulatkan.

### `purchases`

Header pesanan pembelian dari pemasok. `purchase_number` berformat
`PO-YYYYMMDD-NNNN` unik per tenant. `total_amount` hanya nilai informasi
pesanan — belum ada pelacakan pembayaran/AP.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `purchase_number` | `text` | tidak | — | Unik per `(company_id, purchase_number)`. |
| `supplier_id` | `uuid` | tidak | — | FK komposit → `business_partners(company_id, id)`, `RESTRICT`. |
| `warehouse_id` | `uuid` | tidak | — | FK komposit → `warehouses(company_id, id)`, `RESTRICT`. Gudang tujuan penerimaan. |
| `status` | `PurchaseStatus` | tidak | `DRAFT` | `DRAFT → ORDERED → PARTIALLY_RECEIVED → RECEIVED`; `CANCELLED` hanya sebelum ada penerimaan. |
| `note` | `text` | ya | — | Catatan pesanan. |
| `expected_at` | `timestamptz(6)` | ya | — | Perkiraan tanggal tiba. |
| `ordered_at` | `timestamptz(6)` | ya | — | Waktu pesanan dikirim. |
| `received_at` | `timestamptz(6)` | ya | — | Waktu diterima penuh. |
| `cancelled_at` | `timestamptz(6)` | ya | — | Waktu dibatalkan. |
| `created_by_id` | `uuid` | tidak | — | FK → `users.id`, `RESTRICT`. |
| `total_amount` | `decimal(18,2)` | tidak | `0` | Total nilai pesanan. |
| `created_at` / `updated_at` | `timestamptz(6)` | tidak | — | Audit. |

### `purchase_items`

Baris pesanan. `entered_quantity`/`unit_snapshot`/`conversion_factor_snapshot`
menyimpan satuan yang dipilih pembeli; `base_quantity` adalah jumlah
ternormalisasi ke satuan dasar untuk semua perhitungan stok.
`purchase_price` per satuan yang dipilih; `base_unit_price` per satuan dasar
(dibulatkan HALF_UP 2 desimal). `received_base_quantity` kumulatif jumlah
yang sudah diterima dalam satuan dasar.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `purchase_id` | `uuid` | tidak | — | FK komposit → `purchases(company_id, id)`, `RESTRICT`. |
| `product_id` | `uuid` | tidak | — | FK komposit → `products(company_id, id)`, `RESTRICT`. Unik per pesanan. |
| `entered_quantity` | `decimal(18,3)` | tidak | — | Jumlah dalam `unit_snapshot`. |
| `unit_snapshot` | `text` | tidak | — | Label satuan saat pemesanan. |
| `conversion_factor_snapshot` | `decimal(18,6)` | tidak | — | Faktor konversi saat pemesanan; `CHECK (> 0)`. |
| `base_quantity` | `decimal(18,3)` | tidak | — | `entered_quantity × factor`; dasar stok. |
| `purchase_price` | `decimal(18,2)` | tidak | — | Harga beli per satuan terpilih; `CHECK (>= 0)`. |
| `base_unit_price` | `decimal(18,2)` | tidak | — | Harga per satuan dasar; `CHECK (>= 0)`. |
| `line_total` | `decimal(18,2)` | tidak | — | `entered_quantity × purchase_price`. |
| `received_base_quantity` | `decimal(18,3)` | tidak | `0` | Terima kumulatif (satuan dasar); `CHECK (>= 0)`. |
| `created_at` / `updated_at` | `timestamptz(6)` | tidak | — | Audit. |

### `purchase_receipts`

Header satu kali penerimaan (bisa parsial). `receipt_number` berformat
`RCV-YYYYMMDD-NNNN` unik per tenant. `client_request_id` memberi
idempotensi — pengiriman ulang dengan ID sama tidak menggandakan stok.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `purchase_id` | `uuid` | tidak | — | FK komposit → `purchases(company_id, id)`, `RESTRICT`. |
| `receipt_number` | `text` | tidak | — | Unik per `(company_id, receipt_number)`. |
| `received_at` | `timestamptz(6)` | tidak | `now()` | Waktu penerimaan. |
| `received_by_id` | `uuid` | tidak | — | FK → `users.id`, `RESTRICT`. |
| `note` | `text` | ya | — | Catatan penerimaan. |
| `client_request_id` | `text` | ya | — | Unik per `(company_id, client_request_id)`; idempotency key. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Audit. |

### `purchase_receipt_items`

Baris penerimaan per item pesanan. Snapshot satuan/faktor disalin dari
`purchase_items` agar konversi tidak bergantung pada `product_units` yang
mungkin berubah/nonaktif kemudian. Unik `(receipt_id, purchase_item_id)`.

| Kolom | Tipe | Null | Default | Keterangan |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | tidak | — | Primary key. |
| `company_id` | `uuid` | tidak | — | FK → `companies.id`, `RESTRICT`. |
| `receipt_id` | `uuid` | tidak | — | FK komposit → `purchase_receipts(company_id, id)`, `RESTRICT`. |
| `purchase_item_id` | `uuid` | tidak | — | FK komposit → `purchase_items(company_id, id)`, `RESTRICT`. |
| `entered_quantity` | `decimal(18,3)` | tidak | — | Jumlah dalam `unit_snapshot`. |
| `unit_snapshot` | `text` | tidak | — | Label satuan saat penerimaan. |
| `conversion_factor_snapshot` | `decimal(18,6)` | tidak | — | `CHECK (> 0)`. |
| `base_quantity` | `decimal(18,3)` | tidak | — | Jumlah diterima dalam satuan dasar. |
| `created_at` | `timestamptz(6)` | tidak | `now()` | Audit. |

## Modul pajak (Step 11)

Sembilan tabel baru ditambahkan oleh migrasi `20261205000000_add_tax_automation`.
Aturan statistik bersifat global (tanpa `company_id`) di `tax_rules`; konfigurasi
perusahaan berada di `company_tax_profiles` dan `tax_account_mappings`.

| Tabel | Isi |
| --- | --- |
| `company_tax_profiles` | Profil WP perusahaan: status PKP, rezim PPh Final, input turnover eksternal yang dikonfirmasi OWNER. Satu baris per company (`company_id` unique). |
| `tax_rules` | Registry aturan statistik global berversi dan berjangka efektif. **Unique key: `(tax_type, object_key, version)`** — satu versi aturan dapat mencakup beberapa objek (mis. PPN_OUTPUT STANDARD & LUXURY); `rule_key` hanya label kelompok. Index `(tax_type, object_key, effective_from)` untuk resolusi. |
| `tax_account_mappings` | Pemetaan 8 tujuan akun pajak per company (`purpose` unique per company). Tujuan: `OUTPUT_VAT`, `INPUT_VAT`, `PPH_FINAL_EXPENSE`, `PPH_FINAL_PAYABLE`, `PPH21_EXPENSE`, `PPH21_PAYABLE`, `PPH21_NET_PAYABLE`, `PPH23_PAYABLE`. Akun target wajib leaf (tanpa akun anak) — divalidasi di server action maupun query pengaturan, bukan hanya mengandalkan flag `is_postable`. |
| `tax_assessments` | Penetapan pajak bulanan per `tax_type`/`period`; `POSTED` unik per `(company_id, tax_type, period, status)`; menyimpan snapshot `details` + `rule_version` + `journal_entry_id`; void membalik jurnal via `TAX_ASSESSMENT_VOID`. |
| `tax_settlements` | Pelunasan ke negara; `client_request_id` UUID unique per `(company_id, client_request_id)` untuk idempotensi; jurnal `TAX_SETTLEMENT` Dr akun payable / Cr kas. |
| `employee_tax_profiles` | Profil penerima PPh 21 (PTKP, NPWP, tipe penerima) per company. |
| `payroll_runs` | Run payroll per `period`; `POSTED` unik per `(company_id, period, status)`; `client_request_id` opsional; void membalik jurnal via `PAYROLL_VOID`. |
| `payroll_lines` | Baris per karyawan: snapshot `ptkp_status`, `pension_contribution`, `ter_category`, `calculation_method`, `rule_version`, `details`. Unique `(company_id, payroll_run_id, employee_id)`. |
| `tax_withholdings` | Register pemotongan PPh 23 (dan jenis pemotongan lain): unique `(company_id, source_type, source_id)`. |

Perubahan pada tabel existing: `products.tax_category` + `price_includes_vat`
(dengan CHECK `STANDARD/LUXURY/EXEMPT/NON_TAXABLE`), `sales.output_vat_total`,
kolom snapshot VAT pada `sale_items`, `business_partners.npwp`/`pph23_exempt`,
kolom input VAT pada `purchase_receipts`, kolom PPh 23 pada `supplier_payments`
dan `expenses` (+ `partner_id`).

Enum `JournalSourceType` memperoleh `TAX_ASSESSMENT`, `TAX_ASSESSMENT_VOID`,
`TAX_SETTLEMENT`, `PAYROLL`, `PAYROLL_VOID`.

## Modul invoice komersial (Step 13.1 + 13.2)

Tiga tabel baru ditambahkan oleh migrasi `20261206000000_add_sale_invoices`,
ditambah kolom pelanggan opsional pada `sales`. Dokumen yang dihasilkan adalah
**invoice komersial, bukan Faktur Pajak** — PDF memuat disclaimer eksplisit.

| Tabel | Isi |
| --- | --- |
| `sale_invoices` | Identitas logis invoice: satu baris per `(company_id, sale_id)` (unique), `invoice_number` `INV-YYYYMM-####` unik per perusahaan dan stabil sepanjang versi. |
| `invoice_document_versions` | Versi dokumen immutable per invoice. Unique `(invoice_id, version)` dan `(company_id, storage_path)`. Menyimpan `status_snapshot` (`COMPLETED`/`VOIDED` saat generasi), `snapshot_json` (hanya field yang tercetak di invoice — tanpa HPP/margin), `snapshot_sha256`, `pdf_sha256` (hash byte PDF aktual), `storage_path` objek privat, `generator_version`. Tidak pernah di-update/dihapus. |
| `invoice_number_counters` | Counter nomor invoice per `(company_id, period)`; dialokasikan atomik via `upsert ... increment` di dalam transaksi pembuatan invoice. Nomor yang terpakai tidak pernah dipakai ulang. |

### Siklus hidup versi

- Unduhan pertama membuat invoice + versi 1; unduhan berikutnya mengembalikan
  byte tersimpan yang sama (`reused`) tanpa baris baru.
- Bila status sale berubah (mis. `VOIDED`), permintaan berikutnya membuat versi
  baru dengan `status_snapshot` terbaru; versi lama tetap utuh dan dapat diambil
  lewat `storage_path`-nya sendiri.
- Setiap halaman PDF memuat **watermark diagonal** yang digambar langsung ke
  byte dokumen (di belakang konten, opacity rendah): `LUNAS` untuk
  `status_snapshot = COMPLETED`, `DIBATALKAN` untuk `VOIDED`. Label diambil
  eksklusif dari `status_snapshot` versi tersebut — tidak pernah dari input
  klien — sehingga versi historis pra-pembatalan tetap menampilkan `LUNAS`
  dan versi pembatalan menampilkan `DIBATALKAN`. Generator versi
  `invoice-pdf/1.2.0`.
- **Akses versi historis**: `GET /sales/[id]/invoice?v=N` mengembalikan byte
  persis versi N dari storage privat (termasuk versi yang telah digantikan),
  tanpa pernah me-render ulang dari data sale/product terkini. UI detail
  transaksi menampilkan daftar versi (tanggal terbit, status snapshot, prefiks
  hash) dengan label "Riwayat" untuk versi non-terbaru dan penjelasan bahwa
  statusnya mencerminkan saat penerbitan.
- **Verifikasi dokumen**: halaman `/sales/[id]/invoice/verify?v=N`
  memverifikasi byte PDF tersimpan terhadap `pdf_sha256` dan `snapshot_json`
  kanonik terhadap `snapshot_sha256`. Hasil: `VALID` (keduanya cocok),
  `MISMATCH` (salah satu hash berbeda — metadata tidak diubah), atau
  `UNAVAILABLE` (objek storage tidak dapat diambil). Objek yang hilang hanya
  dipulihkan lewat render deterministik yang hash-nya cocok; verifikasi tidak
  pernah menimpa file atau mengubah hash tercatat. Setiap verifikasi eksplisit
  dicatat sebagai audit `VERIFY` (hanya outcome + prefiks hash).
- Byte PDF disimpan di bucket Supabase Storage **privat**
  (`INVOICE_STORAGE_BUCKET`, default `invoice-documents`) pada path
  `invoices/<company_id>/<invoice_number>/v<version>-<hash12>.pdf`, diunggah
  dengan `x-upsert:false` (tidak pernah menimpa). Unduhan hanya lewat route
  terautentikasi `/sales/[id]/invoice` — tidak ada URL publik.
- Bila objek storage versi terkini hilang, sistem merender ulang dari
  `snapshot_json` versi tersebut dan hanya menyajikan ulang byte bila
  `snapshot_sha256` dan `pdf_sha256` hasil render cocok dengan yang tercatat
  (renderer deterministik — tanggal dokumen PDF dipatok ke `issued_at`).
  Ketidakcocokan hash menghasilkan error integritas; tidak ada versi baru
  yang dibuat dan tidak ada objek yang ditimpa.

### Penomoran

`INV-YYYYMM-####` per perusahaan per bulan (periode mengikuti timezone
perusahaan, Asia/Jakarta). Berbeda dengan `TRX-YYYYMMDD-NNNN` milik POS yang
reset harian — nomor invoice tidak pernah memakai ulang sequence harian.

### RBAC & isolasi tenant

Permission baru `sales.invoice` diberikan ke ADMIN, OWNER, MANAGER, dan
FINANCE; CASHIER memilikinya tetapi akses dibatasi ke sale buatannya sendiri
kecuali memiliki `sales.viewAll`. Lookup selalu `company_id`-scoped; akses
lintas tenant mengembalikan 404. Audit: `CREATE` (SaleInvoice), `GENERATE`
(InvoiceDocumentVersion), `DOWNLOAD` (SaleInvoice, dengan flag `historical`/
`restored`), `VERIFY` (InvoiceDocumentVersion — Step 13.2, enum ditambahkan
oleh migrasi lokal `20261207000000_add_verify_audit_action` yang belum
deploy).

### Prasyarat produksi

- Bucket Storage privat `invoice-documents` (buat manual; kode tidak membuat
  infrastruktur storage).
- Env server-only: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  opsional `INVOICE_STORAGE_BUCKET`. Tanpa env tersebut generate/download
  gagal dengan error konfigurasi — tidak ada fallback ke storage publik
  maupun kolom binary di PostgreSQL.

## Registry anchor off-chain (Step 13.3A)

Tabel `document_anchors` (migrasi lokal `20261208000000_add_document_anchors`,
**belum deploy**) mencatat registrasi hash dokumen invoice ke **registry
off-chain internal NIAGARA** — bukan blockchain, bukan anchor publik.

| Kolom | Isi |
| --- | --- |
| `document_version_id` | Versi dokumen invoice yang didaftarkan (FK komposit `(company_id, document_version_id)` → `invoice_document_versions(company_id, id)`, `RESTRICT`). Unique `(company_id, document_version_id)` — satu record per versi. |
| `status` | `PENDING` / `CONFIRMED` / `FAILED`. Alur saat ini hanya menulis `CONFIRMED`. |
| `provider` / `chain_id` | `OFFCHAIN_REGISTRY` / `OFFCHAIN_REGISTRY` — eksplisit bahwa ini registry internal, bukan chain publik. Provider abstrak (`DocumentAnchorProvider`) menyiapkan provider chain nyata di masa depan. |
| `payload_hash` | `pdf_sha256` versi dokumen **setelah verifikasi VALID** — bukan input klien. Tidak pernah diperbarui diam-diam. |
| `anchor_tx_hash` | Selalu `NULL` untuk provider off-chain. |
| `anchored_at` | Waktu registrasi. |

- Pendaftaran (`registerDocumentAnchor`) mensyaratkan dokumen terverifikasi
  `VALID` (hash PDF + snapshot cocok). `MISMATCH`/`UNAVAILABLE` ditolak.
- Idempoten: retry identik mengembalikan record yang ada (`created=false`)
  tanpa audit duplikat; record tidak konsisten (provider/hash berbeda)
  ditolak 409; race insert diselesaikan unique constraint → pemenang dibaca
  ulang.
- UI: status registry tampil di daftar versi pada detail transaksi dan di
  halaman verifikasi, dengan label "NIAGARA Off-chain Registry" — tidak
  pernah disebut "blockchain verified" atau "publicly anchored".
- **Keterbatasan penting**: registry berada di PostgreSQL yang sama dengan
  data invoice — ia BUKAN bukti independen terhadap penyerang dengan akses
  database istimewa. Ia melengkapi verifikasi hash, bukan menggantikannya.
- Audit `ANCHOR` (enum ditambahkan di migrasi yang sama, belum deploy)
  mencatat outcome + prefiks hash saja.

## Index dan constraint

| Index | Tujuan |
| --- | --- |
| `users_email_key` (unique) | Login unik. |
| `users_company_id_role_idx` | Filter pengguna per peran. |
| `users_company_id_is_active_idx` | Filter pengguna aktif. |
| `categories_company_id_name_key` (unique) | Nama kategori unik per tenant. |
| `categories_company_id_is_active_idx` | Daftar kategori aktif. |
| `products_company_id_sku_key` (unique) | SKU unik per tenant. |
| `products_company_id_name_idx` | Pencarian/urut nama. |
| `products_company_id_category_id_idx` | Filter kategori. |
| `products_company_id_is_active_idx` | Katalog POS. |
| `sales_company_id_transaction_number_key` (unique) | Nomor transaksi unik per tenant. |
| `sales_company_id_client_request_id_key` (unique) | Idempotensi checkout. |
| `sales_company_id_sold_at_idx` | Laporan periode. |
| `sales_company_id_status_idx` | Pemisahan transaksi void. |
| `sales_cashier_id_idx` | Riwayat milik kasir. |
| `sale_items_sale_id_idx` | Detail transaksi. |
| `sale_items_product_id_idx` | Produk terlaris. |
| `stock_movements_company_id_created_at_idx` | Buku besar per periode. |
| `stock_movements_product_id_created_at_idx` | Riwayat per produk. |
| `stock_movements_company_id_movement_type_idx` | Filter jenis pergerakan. |
| `stock_movements_company_id_reference_type_reference_id_idx` | Audit per referensi. |
| `accounts_company_id_id_key` (unique) | Target FK komposit induk–anak. |
| `accounts_company_id_code_key` (unique) | Kode akun unik per tenant. |
| `accounts_company_id_type_idx` | Filter/kelompok akun per klasifikasi. |
| `accounts_company_id_parent_id_idx` | Traversal hirarki COA. |
| `accounts_company_id_is_active_idx` | Daftar akun aktif. |
| `products_company_id_id_key` (unique) | Target FK komposit `product_stocks`/`stock_transfer_items`. |
| `warehouses_company_id_id_key` (unique) | Target FK komposit gudang. |
| `warehouses_company_id_code_key` (unique) | Kode gudang unik per tenant. |
| `warehouses_one_default_per_company` (unique parsial) | Maksimal satu gudang default aktif per perusahaan. |
| `warehouses_company_id_is_active_idx` | Daftar gudang aktif. |
| `warehouses_company_id_is_default_idx` | Pencarian gudang default. |
| `product_stocks_company_id_product_id_warehouse_id_key` (unique) | Satu saldo per produk per gudang. |
| `product_stocks_company_id_warehouse_id_idx` | Saldo per gudang. |
| `product_stocks_company_id_product_id_idx` | Saldo per produk. |
| `stock_transfers_company_id_transfer_number_key` (unique) | Nomor transfer unik per tenant. |
| `stock_transfers_company_id_id_key` (unique) | Target FK komposit item/movement transfer. |
| `stock_transfers_company_id_status_idx` | Filter status transfer. |
| `stock_transfers_company_id_created_at_idx` | Riwayat transfer per periode. |
| `stock_transfer_items_transfer_id_product_id_key` (unique) | Satu baris produk per transfer. |
| `stock_transfer_items_company_id_product_id_idx` | Riwayat per produk. |
| `business_partners_company_id_id_key` (unique) | Target FK / identitas tenant. |
| `business_partners_company_id_code_key` (unique) | Kode mitra unik per tenant (NULL diizinkan). |
| `business_partners_company_id_partner_type_idx` | Filter jenis mitra. |
| `business_partners_company_id_is_active_idx` | Filter mitra aktif. |
| `product_units_company_id_id_key` (unique) | Identitas tenant. |
| `product_units_product_id_unit_key` (unique) | Label satuan unik per produk. |
| `product_units_product_id_unit_lower_key` (unique) | Unik case-insensitive per produk. |
| `product_units_company_id_product_id_idx` | Lookup satuan per produk. |
| `product_units_company_id_is_active_idx` | Satuan aktif untuk POS/adjust/transfer. |
| `purchases_company_id_id_key` (unique) | Target FK komposit / identitas tenant. |
| `purchases_company_id_purchase_number_key` (unique) | Nomor PO unik per tenant. |
| `purchases_company_id_status_idx` | Filter status pesanan. |
| `purchases_company_id_supplier_id_idx` | Riwayat per pemasok. |
| `purchases_company_id_created_at_idx` | Riwayat per periode. |
| `purchase_items_company_id_id_key` (unique) | Target FK komposit. |
| `purchase_items_purchase_id_product_id_key` (unique) | Satu baris produk per pesanan. |
| `purchase_items_company_id_product_id_idx` | Riwayat pembelian per produk. |
| `purchase_receipts_company_id_id_key` (unique) | Target FK komposit. |
| `purchase_receipts_company_id_receipt_number_key` (unique) | Nomor RCV unik per tenant. |
| `purchase_receipts_company_id_client_request_id_key` (unique) | Idempotency key penerimaan. |
| `purchase_receipts_company_id_purchase_id_idx` | Riwayat penerimaan per pesanan. |
| `purchase_receipt_items_receipt_id_purchase_item_id_key` (unique) | Satu baris item per penerimaan. |
| `purchase_receipt_items_company_id_purchase_item_id_idx` | Riwayat per item pesanan. |
| `sales_company_id_customer_id_idx` | Riwayat penjualan per pelanggan. |
| `sale_invoices_company_id_sale_id_key` (unique) | Satu invoice logis per sale per tenant. |
| `sale_invoices_company_id_invoice_number_key` (unique) | Nomor invoice unik per tenant. |
| `sale_invoices_company_id_id_key` (unique) | Target FK komposit. |
| `sale_invoices_company_id_created_at_idx` | Daftar invoice per periode. |
| `invoice_document_versions_invoice_id_version_key` (unique) | Satu versi per nomor versi; mencegah penimpaan. |
| `invoice_document_versions_company_id_storage_path_key` (unique) | Satu objek storage per path per tenant. |
| `invoice_document_versions_company_id_created_at_idx` | Riwayat versi per periode. |
| `invoice_number_counters_company_id_period_key` (unique) | Satu counter per perusahaan per bulan. |
| `invoice_document_versions_company_id_id_key` (unique) | Target FK komposit registry anchor (Step 13.3A). |
| `document_anchors_company_id_document_version_id_key` (unique) | Satu record registry per versi dokumen per tenant. |
| `document_anchors_company_id_created_at_idx` | Riwayat registrasi per periode. |

Semua foreign key memakai `ON DELETE RESTRICT` (kecuali
`products.category_id` → `SET NULL`), sehingga riwayat transaksi tidak dapat
terhapus secara tidak sengaja.

## Aturan data dan perhitungan

### Uang dan kuantitas
- Uang: `Decimal(18,2)` — maksimum 16 digit sebelum desimal.
- Kuantitas: `Decimal(18,3)`.
- Aplikasi menggunakan `Prisma.Decimal`; tidak ada aritmetika floating point
  untuk total, HPP, atau laba.
- `sales.total_amount = Σ sale_items.subtotal`.
- `subtotal = quantity × selling_price_snapshot`, dibulatkan ke 2 desimal.
- `laba kotor = Σ (base_quantity × purchase_cost_snapshot)` untuk
  transaksi `COMPLETED`; `purchase_cost_snapshot` adalah HPP per satuan
  dasar.

### Waktu
- Semua waktu disimpan sebagai `timestamptz(6)` (UTC di database).
- Batas hari/bulan/tahun dihitung di `Asia/Jakarta` (UTC+7), lalu dikonversi
  ke UTC untuk query.
- Tahun fiskal dimulai pada `companies.fiscal_year_start_month`.

### Stok
- `product_stocks` adalah saldo otoritatif per gudang;
  `products.stock_quantity` tetap total perusahaan untuk kompatibilitas.
  Keduanya wajib diperbarui atomik dalam satu transaksi.
- Ledger ada di `stock_movements`; `warehouse_id` mencatat gudang tempat
  saldo berubah dan `transfer_id` menautkan ke transfer terkait.
- `SALE` mengurangi stok; `SALE_VOID` menambah stok.
- `STOCK_IN` menambah; `STOCK_OUT` mengurangi; `ADJUSTMENT` dapat menambah
  atau mengurangi sesuai stok opname.
- `TRANSFER_OUT`/`TRANSFER_IN` mencatat kaki keluar/masuk pada transfer
  antar-gudang.
- Checkout memakai update kondisional
  (`stock_quantity >= quantity`) di dalam transaksi database, sehingga dua
  checkout bersamaan tidak dapat membuat stok negatif.
- Setiap perubahan stok wajib menulis satu baris `stock_movements`.
- Semua saldo (`products.stock_quantity`, `product_stocks`,
  `stock_movements`, `stock_transfer_items.quantity`) dan `sale_items.
  base_quantity` disimpan dalam **satuan dasar** produk. Input dalam
  satuan bertingkat (`product_units`) selalu dikonversi ke satuan dasar
  sebelum penulisan; hasil konversi harus tepat dalam 3 desimal.

### Void
- Hanya `OWNER` dan `MANAGER` yang dapat membatalkan.
- Alasan wajib diisi.
- Status berubah `COMPLETED → VOIDED`, `voided_at`, `voided_by_id`, dan
  `void_reason` diisi.
- Stok dikembalikan dan pergerakan `SALE_VOID` dicatat.
- Baris transaksi tidak dihapus.
- Transaksi `VOIDED` dikecualikan dari pendapatan, HPP, laba, jumlah transaksi,
  metode pembayaran, dan produk terlaris.

### Idempotensi
- Klien POS mengirim `clientRequestId` (UUID) per percobaan checkout.
- Unique index `(company_id, client_request_id)` mencegah dua transaksi dari
  satu permintaan.
- Jika permintaan diulang, server mengembalikan transaksi yang sudah ada
  alih-alih membuat transaksi baru.

### Isolasi tenant
- Setiap query baca dan aksi tulis memakai `companyId` dari sesi yang
  diverifikasi.
- Mencari entitas hanya dengan `id` tanpa `companyId` dilarang.
- `sale_items` diakses melalui `sale` yang sudah difilter `companyId`.

## Seed

`prisma/seed.ts` membuat:

- 1 perusahaan: `Niagara Retail Nusantara`.
- 5 pengguna (satu per peran).
- 6 kategori.
- 25 produk, termasuk produk stok menipis dan habis.
- Transaksi 90 hari terakhir dengan distribusi metode pembayaran.
- Beberapa transaksi `VOIDED`.
- Pergerakan stok awal, penjualan, void, dan penyesuaian.

Seed dapat dijalankan ulang dan hanya mengganti data perusahaan demo.


## Feature 20.1 — Branch foundation (pending migration)

Organizational hierarchy: **Company → Branch → Warehouse**.

- `branches`: operational location per company. Unique `(company_id, code)`
  and composite `(company_id, id)` for tenant-safe relations. Status
  `ACTIVE`/`INACTIVE`, optional address, timezone (inherits company default).
- `user_branch_accesses`: composite PK `(company_id, user_id, branch_id)`;
  composite FKs to `users(company_id,id)` and `branches(company_id,id)`
  guarantee same-company membership. OWNER is authorized implicitly and
  needs no rows; every other role requires explicit membership.
- `companies.default_branch_id` → `branches(company_id,id)` via composite
  FK `(id, default_branch_id)`; authoritative default-branch pointer.
- `users.default_branch_id` → same-company branch (composite FK).
- `warehouses.branch_id` NOT NULL → `branches(company_id,id)`; every
  warehouse belongs to exactly one branch.

Backfill (migration `20261210000000_add_branches`): creates `PUSAT` /
`Kantor Pusat` per company (conflicting metadata fails loudly), sets
company/user default pointers, grants non-OWNER users PUSAT membership,
assigns all warehouses to PUSAT, then enforces `branch_id NOT NULL`.

Deferred: branch selector, runtime `allowedBranches()` authorization,
branch-scoped transactions/reports (Features 20.2+). Company-level opening
balances and manual journals remain unallocated to branches.


## Feature 20.2 — Branch authorization (application layer)

- `allowedBranches(user)`: OWNER -> all same-company branches; other roles
  -> explicit `user_branch_accesses` rows only. Zero memberships = no access.
- `requireCurrentBranch(user)`: OWNER -> `companies.default_branch_id`;
  others -> `users.default_branch_id`, which must be a member branch.
  Fails closed on missing/foreign/inactive-for-write branches.
- Inactive branches: readable for history, rejected for new writes
  (`forWrite` / `canWriteBranch`).
- Membership actions (`users.manage`, effectively OWNER-only): assign
  (idempotent), remove (blocked while it is the user's default; non-OWNER
  must keep >=1 membership), set default (non-OWNER requires membership).
- Role changes sync membership atomically: ->OWNER keeps rows as history;
  OWNER->non-OWNER guarantees >=1 membership (company default assigned when
  none) and a valid member default branch.
- Current branch is resolved from validated DB defaults; no session claims
  are trusted. Branch switching UI deferred to Feature 20.9; existing
  module queries are NOT yet branch-scoped.

## Feature 20.3 — Branch-aware warehouse & stock layer

- `Warehouse.branchId` is authoritative for every stock read/write. All
  warehouse lookups remain company-scoped first, then branch-validated.
- New helpers in `src/lib/branch-access.ts`:
  - `getAllowedWarehouseIds(user)` — warehouses inside allowed branches.
  - `warehouseBranchWhere(user)` / `warehouseIdScopeWhere(user)` — Prisma
    where-fragments for branch-scoped queries.
  - `assertWarehouseBranchAccess(tx, user, warehouseId, {forWrite})` —
    in-transaction warehouse -> branch resolution + membership + ACTIVE
    check (TOCTOU-safe, uses the mutation's tx client).
- `applyStockDelta` accepts `actor?: CurrentUser`; when present it calls
  `assertWarehouseBranchAccess(..., {forWrite: true})` inside the same
  transaction. All stock-mutation paths pass the actor: POS sale checkout,
  sale void/restock, purchase receiving, manual inventory adjustments,
  stock-opname posting.
- Stock transfers validate BOTH source and destination branches via
  `assertTransferableWarehouses` (now takes the `CurrentUser`).
- Stock-opname session creation and product-create opening stock also
  assert branch write access.
- Read scoping: warehouse list/stats/detail/options/default/per-product
  stocks, POS warehouses + catalog (out-of-scope warehouse => empty
  catalog, non-disclosing), stock movements, stock card (running balances
  computed over the authorized series before pagination), transfer
  list/stats/detail/product-options (visible when EITHER endpoint branch
  is allowed), opname sessions/detail/options.
- Legacy `stock_movements.warehouse_id IS NULL` rows carry no branch and
  remain visible to authorized users (unattributed company history);
  operational writes always resolve a concrete warehouse branch.
- `products.stock_quantity` and the product catalog remain company-level
  (products are not branch-owned); per-branch quantities are exposed via
  warehouse-scoped stock queries. Dashboard aggregates are company-level
  and unchanged — branch-aware sales metrics belong to a later phase.
- No branch selector UI; current branch still resolves from validated DB
  defaults (Feature 20.9 will add switching).
