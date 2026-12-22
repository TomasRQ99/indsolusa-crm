import type { BoxFailure } from "@/lib/mailbox";
import { imapBox } from "@/lib/mailbox-imap";

type T = (es: string, en: string) => string;

/** Why one mailbox could not be read or answered from, in plain words, with who fixes it and where. */
export function mailboxProblem(f: Pick<BoxFailure, "code" | "box" | "detail">, t: T): string {
  const b = f.box;
  const addr = b?.address ?? "";
  const n = b?.n ?? 2;
  const x = imapBox(n);
  switch (f.code) {
    case "NOT_CONFIGURED":
      return t("El correo de la empresa (Microsoft) no está configurado en este servidor.", "Company email (Microsoft) isn't configured on this server.");
    case "DENIED":
      return t(`Microsoft no dio permiso para leer ${addr || "este buzón"}. En Microsoft Entra, la app de SOLU necesita los permisos de aplicación Mail.Read y Mail.Send con «Grant admin consent». Si la empresa limitó qué buzones lee SOLU, este buzón debe estar en el grupo permitido (el cambio tarda hasta 2 horas).`,
        `Microsoft denied reading ${addr || "this mailbox"}. In Microsoft Entra, SOLU's app needs the Mail.Read and Mail.Send application permissions with “Grant admin consent”. If the company limited which mailboxes SOLU reads, this mailbox must be in the allowed group (the change takes up to 2 hours).`);
    case "NO_MAILBOX":
      if (b?.kind === "TEAM") return t(`Microsoft no encontró el buzón ${addr} en la cuenta de Microsoft 365 de la empresa. Gerencia revisa la dirección en EQUIPO → Buzones compartidos.`, `Microsoft did not find the mailbox ${addr} in the company's Microsoft 365 account. Management checks the address in TEAM → Shared mailboxes.`);
      if (b?.kind === "COMPANY") return t(`Microsoft no encontró el buzón de la empresa ${addr}.`, `Microsoft did not find the company mailbox ${addr}.`);
      return t(`Microsoft no encontró el buzón ${addr}. SOLU solo puede leer buzones de la misma cuenta de Microsoft 365 que el correo de la empresa. Si tu correo es otro, cámbialo en EQUIPO → Configuración → Mi perfil.`, `Microsoft did not find the mailbox ${addr}. SOLU can only read mailboxes of the same Microsoft 365 account as the company email. If your email is a different one, change it in TEAM → Settings → My profile.`);
    case "X_SETUP":
      return t(`Al buzón ${x.address || addr || "conectado"} le faltan datos en Render: ${x.missing.join(", ")}. Gerencia los pega en Render → Environment y guarda con «Save, rebuild, and deploy».`, `The mailbox ${x.address || addr || "connected"} is missing data in Render: ${x.missing.join(", ")}. Management pastes them in Render → Environment and saves with “Save, rebuild, and deploy”.`);
    case "X_AUTH":
      return t(`El servidor del correo no aceptó el usuario o la contraseña. Revisa en Render MAILBOX${n}_PASSWORD (y MAILBOX${n}_USER si el usuario no es el correo completo). Si cambiaste la contraseña del buzón, hay que cambiarla también en Render.`, `The mail server did not accept the user or the password. Check MAILBOX${n}_PASSWORD in Render (and MAILBOX${n}_USER if the user is not the full address). If you changed the mailbox password, change it in Render too.`);
    case "X_FOLDER":
      return t(`SOLU no encontró la carpeta de enviados de este buzón. Escribe su nombre exacto en Render, en MAILBOX${n}_SENT_FOLDER. Carpetas que tiene el buzón: `, `SOLU did not find this mailbox's sent folder. Type its exact name in Render, in MAILBOX${n}_SENT_FOLDER. Folders the mailbox has: `) + f.detail;
    case "X_OWNER":
      return t("Ese buzón solo lo abre su dueño.", "Only its owner opens that mailbox.");
    case "NO_ACCESS":
      return t("Ese buzón no está abierto para ti. Gerencia decide quién abre cada buzón compartido, en EQUIPO → Buzones compartidos.", "That mailbox is not open to you. Management decides who opens each shared mailbox, in TEAM → Shared mailboxes.");
    case "UNCERTAIN":
      return t(`La conexión se cortó mientras salía la respuesta: puede que sí haya salido. Revisa los Enviados de ${addr || "ese buzón"} antes de responder otra vez.`, `The connection was cut while the reply was going out: it may have gone. Check the Sent folder of ${addr || "that mailbox"} before replying again.`);
    default:
      return t("No se pudo leer el buzón: ", "Couldn't read the mailbox: ") + f.detail;
  }
}
