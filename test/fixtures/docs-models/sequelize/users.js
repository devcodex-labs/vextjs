import { DataTypes } from "sequelize";
import { sequelize, runtimeName, runtimeFields } from "./helper.js";

throw new Error("DOCS_FIXTURE_MODULE_MUST_NOT_EXECUTE");

export const User = sequelize.define(
  "User",
  {
    userKey: { type: DataTypes.INTEGER, primaryKey: true, field: "user_key" },
    email: {
      type: DataTypes.STRING(320),
      allowNull: false,
      field: "email_addr",
    },
  },
  { tableName: "billing_users" },
);

sequelize.define(runtimeName(), { secret: DataTypes.STRING });

export const CaseVariant = sequelize.define("user", {
  ...runtimeFields(),
  tag: { type: DataTypes.STRING, allowNull: true },
  dynamicField: runtimeFields(),
});
