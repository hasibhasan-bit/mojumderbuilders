import { resetDb } from "../scripts/reset";

export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://mb:mb_dev_pw@localhost:5432/mojumder_test";
  if (!/test/.test(url)) throw new Error("TEST_DATABASE_URL must point to a *test* database");
  await resetDb(url, false);
}
