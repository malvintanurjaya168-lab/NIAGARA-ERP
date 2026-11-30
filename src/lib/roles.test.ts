import { describe, expect, it } from "vitest";
import { can } from "@/lib/roles";

describe("accounts permissions", () => {
  it("OWNER can view and manage accounts", () => {
    expect(can("OWNER", "accounts.view")).toBe(true);
    expect(can("OWNER", "accounts.manage")).toBe(true);
  });

  it("MANAGER can view but not manage accounts", () => {
    expect(can("MANAGER", "accounts.view")).toBe(true);
    expect(can("MANAGER", "accounts.manage")).toBe(false);
  });

  it("FINANCE can view but not manage accounts", () => {
    expect(can("FINANCE", "accounts.view")).toBe(true);
    expect(can("FINANCE", "accounts.manage")).toBe(false);
  });

  it("INVENTORY_STAFF and CASHIER have no account access", () => {
    expect(can("INVENTORY_STAFF", "accounts.view")).toBe(false);
    expect(can("INVENTORY_STAFF", "accounts.manage")).toBe(false);
    expect(can("CASHIER", "accounts.view")).toBe(false);
    expect(can("CASHIER", "accounts.manage")).toBe(false);
  });
});

describe("warehouse permissions", () => {
  it("OWNER can view and manage warehouses", () => {
    expect(can("OWNER", "warehouses.view")).toBe(true);
    expect(can("OWNER", "warehouses.manage")).toBe(true);
  });

  it("MANAGER can view and manage warehouses", () => {
    expect(can("MANAGER", "warehouses.view")).toBe(true);
    expect(can("MANAGER", "warehouses.manage")).toBe(true);
  });

  it("INVENTORY_STAFF can view but not manage warehouses", () => {
    expect(can("INVENTORY_STAFF", "warehouses.view")).toBe(true);
    expect(can("INVENTORY_STAFF", "warehouses.manage")).toBe(false);
  });

  it("CASHIER and FINANCE have no warehouse access", () => {
    expect(can("CASHIER", "warehouses.view")).toBe(false);
    expect(can("CASHIER", "warehouses.manage")).toBe(false);
    expect(can("FINANCE", "warehouses.view")).toBe(false);
    expect(can("FINANCE", "warehouses.manage")).toBe(false);
  });

  it("OWNER, MANAGER, and INVENTORY_STAFF can manage transfers", () => {
    for (const role of ["OWNER", "MANAGER", "INVENTORY_STAFF"] as const) {
      expect(can(role, "transfers.view")).toBe(true);
      expect(can(role, "transfers.manage")).toBe(true);
    }
  });

  it("FINANCE can view but not manage transfers; CASHIER has no access", () => {
    expect(can("FINANCE", "transfers.view")).toBe(true);
    expect(can("FINANCE", "transfers.manage")).toBe(false);
    expect(can("CASHIER", "transfers.view")).toBe(false);
    expect(can("CASHIER", "transfers.manage")).toBe(false);
  });
});

describe("partner permissions", () => {
  it("OWNER can view and manage partners", () => {
    expect(can("OWNER", "partners.view")).toBe(true);
    expect(can("OWNER", "partners.manage")).toBe(true);
  });

  it("MANAGER can view and manage partners", () => {
    expect(can("MANAGER", "partners.view")).toBe(true);
    expect(can("MANAGER", "partners.manage")).toBe(true);
  });

  it("FINANCE can view but not manage partners", () => {
    expect(can("FINANCE", "partners.view")).toBe(true);
    expect(can("FINANCE", "partners.manage")).toBe(false);
  });

  it("INVENTORY_STAFF and CASHIER have no partner access", () => {
    expect(can("INVENTORY_STAFF", "partners.view")).toBe(false);
    expect(can("INVENTORY_STAFF", "partners.manage")).toBe(false);
    expect(can("CASHIER", "partners.view")).toBe(false);
    expect(can("CASHIER", "partners.manage")).toBe(false);
  });
});

describe("journal permissions", () => {
  it("OWNER, MANAGER, and FINANCE can view journals", () => {
    expect(can("OWNER", "journals.view")).toBe(true);
    expect(can("MANAGER", "journals.view")).toBe(true);
    expect(can("FINANCE", "journals.view")).toBe(true);
  });

  it("INVENTORY_STAFF and CASHIER cannot view journals", () => {
    expect(can("INVENTORY_STAFF", "journals.view")).toBe(false);
    expect(can("CASHIER", "journals.view")).toBe(false);
  });

  it("only OWNER can manage account mappings via accounts.manage", () => {
    expect(can("OWNER", "accounts.manage")).toBe(true);
    expect(can("MANAGER", "accounts.manage")).toBe(false);
    expect(can("FINANCE", "accounts.manage")).toBe(false);
    expect(can("INVENTORY_STAFF", "accounts.manage")).toBe(false);
    expect(can("CASHIER", "accounts.manage")).toBe(false);
  });
});

describe("audit log permissions", () => {
  it("OWNER, MANAGER, and FINANCE can view audit logs", () => {
    expect(can("OWNER", "audit.view")).toBe(true);
    expect(can("MANAGER", "audit.view")).toBe(true);
    expect(can("FINANCE", "audit.view")).toBe(true);
  });

  it("INVENTORY_STAFF and CASHIER cannot view audit logs", () => {
    expect(can("INVENTORY_STAFF", "audit.view")).toBe(false);
    expect(can("CASHIER", "audit.view")).toBe(false);
  });
});
