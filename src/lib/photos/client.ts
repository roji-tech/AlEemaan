import { GENERIC_ERROR, NETWORK_ERROR, SESSION_ENDED, sendForm, sendJson, type Reply } from "@/components/auth/postJson";

// Sending and removing a photograph from the browser (task 0144). One place for the words a person sees when it does not work.

const said = (reply: Reply) =>
  reply.code === "NETWORK" ? NETWORK_ERROR : reply.status === 401 ? SESSION_ENDED : (reply.message ?? GENERIC_ERROR);

export type PhotoReply = { ok: true; photoUrl: string | null } | { ok: false; message: string };

export async function uploadPhoto(endpoint: string, picture: Blob): Promise<PhotoReply> {
  const form = new FormData();
  form.append("file", picture, "photo.jpg");
  const reply = await sendForm(endpoint, form);
  return reply.ok ? { ok: true, photoUrl: String(reply.data?.photoUrl ?? "") || null } : { ok: false, message: said(reply) };
}

export async function deletePhoto(endpoint: string): Promise<PhotoReply> {
  const reply = await sendJson(endpoint, "DELETE");
  return reply.ok ? { ok: true, photoUrl: null } : { ok: false, message: said(reply) };
}
