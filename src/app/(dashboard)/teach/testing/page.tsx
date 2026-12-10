import { redirect } from "next/navigation";

/** /teach/testing: Testing (the Lab's new name, 10 Dec) lives at /teach/lab. */
export default function TestingPage() {
  redirect("/teach/lab");
}
