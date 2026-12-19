import { DataTypes, Model } from "sequelize";
import { sequelize } from "./helper.js";

throw new Error("DOCS_FIXTURE_MODULE_MUST_NOT_EXECUTE");

export class Invoice extends Model {
  declare invoiceNumber: number;
  declare total: string;
}

Invoice.init(
  {
    invoiceNumber: { type: DataTypes.INTEGER, primaryKey: true },
    total: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      field: "amount",
    },
  },
  { sequelize, modelName: "Invoice", tableName: "invoices" },
);
