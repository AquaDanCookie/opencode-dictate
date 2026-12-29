const { errorMessage } = require("./errors")

const DIALOG = "answer"

/** Lets a spoken "SQLite." pick the option "SQLite (Recommended)". */
const normalize = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/\(recommended\)/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

/**
 * Answers the questions the agent asks.
 *
 * A plugin cannot type into the host's own question box: `Composer.InsertText`
 * writes to the prompt behind it. This shows the question in a dialog instead
 * and replies through the server, which closes the host's box too.
 */
function createAnswerCard(deps) {
  const { ctx, ui, services, t, touch, isBusy, isRecording, toggleDictation, onClose } = deps
  const { server, sessions, dialog } = services
  const editor = ctx.CreateEditor("")

  /** @type {any} */
  let card

  const request = async (method, path, body) => {
    const res = await server.RequestAsync(method, path, body, {
      server: card ? card.server : undefined,
      timeout: 15,
    })
    if (!res || !res.ok) {
      const message = res && res.json && (res.json.message || (res.json.data && res.json.data.message))
      throw new Error(message || (res && (res.error || res.text)) || `HTTP ${res ? res.status : 0}`)
    }
    return res.json
  }

  /** A question of a subagent shows in the session that started it. */
  const shownIn = (sessionId, routed) => {
    let id = sessionId
    for (let depth = 0; id && depth < 8; depth++) {
      if (id === routed.id) return true
      const session = sessions.Get(id, routed.serverId)
      id = session ? session.parentId : undefined
    }
    return false
  }

  const findPending = async () => {
    const routed = sessions.Routed()
    if (!routed) return undefined
    const res = await server.RequestAsync("GET", "/api/form", undefined, {
      server: routed.serverId || undefined,
      directory: routed.directory || undefined,
      timeout: 3,
    })
    const forms = res && res.ok && res.json && Array.isArray(res.json.data) ? res.json.data : []
    const questions = forms.filter((form) => form.metadata && form.metadata.kind === "question")
    const form =
      questions.find((entry) => entry.sessionID === routed.id) ||
      questions.find((entry) => shownIn(entry.sessionID, routed))
    return form ? { form, server: routed.serverId || undefined } : undefined
  }

  const field = () => card.form.fields[card.index]
  const current = () => card.answers[card.index]
  const isOpen = () => !!card

  const go = (index) => {
    card.index = index
    editor.SetText(current().text)
    editor.Focus()
    touch()
  }

  const close = () => {
    card = undefined
    editor.SetText("")
    touch()
  }

  /** Opens the card if the agent is waiting for an answer in this session. */
  const openPending = async () => {
    if (card) return true
    let found
    try {
      found = await findPending()
    } catch {}
    if (!found || card) return !!card
    card = {
      ...found,
      index: 0,
      answers: found.form.fields.map(() => ({ text: "", picks: [] })),
      sending: false,
      error: "",
    }
    editor.SetText("")
    dialog.Open(DIALOG)
    editor.Focus()
    touch()
    return true
  }

  const pick = (value) => {
    const answer = current()
    if (field().type === "multiselect") {
      answer.picks = answer.picks.includes(value)
        ? answer.picks.filter((entry) => entry !== value)
        : [...answer.picks, value]
    } else {
      answer.picks = [value]
      answer.text = ""
      editor.SetText("")
    }
    touch()
  }

  /** Adds dictated text to the question on screen. */
  const add = (text) => {
    if (!card) return
    const answer = current()
    const spoken = normalize(text)
    const option = answer.text ? undefined : (field().options || []).find((entry) => normalize(entry.label) === spoken)
    if (option) {
      if (!answer.picks.includes(option.value)) pick(option.value)
    } else {
      const separator = answer.text && !/\s$/.test(answer.text) ? " " : ""
      editor.SetText(answer.text + separator + text)
    }
    editor.Focus()
    touch()
  }

  editor.Changed.Connect((text) => {
    if (!card) return
    const answer = current()
    answer.text = text
    // One choice only: a typed answer replaces the option.
    if (text.trim() && field().type !== "multiselect") answer.picks = []
    touch()
  })

  const reply = () => {
    const answer = {}
    card.form.fields.forEach((entry, index) => {
      const { text, picks } = card.answers[index]
      const typed = text.trim()
      if (entry.type === "multiselect") {
        const values = typed ? [...picks, typed] : picks
        if (values.length > 0) answer[entry.key] = values
      } else if (typed || picks.length > 0) {
        answer[entry.key] = typed || picks[0]
      }
    })
    return answer
  }

  const send = async () => {
    const answer = reply()
    if (card.sending || Object.keys(answer).length === 0) return
    const sent = card
    card.sending = true
    card.error = ""
    touch()
    try {
      const { id, sessionID } = card.form
      const path = `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(id)}/reply`
      await request("POST", path, { answer })
      if (card === sent) {
        close()
        dialog.Close()
      }
    } catch (cause) {
      // The card stays open, so the answer is not lost.
      sent.sending = false
      sent.error = t("question.error", { error: errorMessage(cause, "?") })
      touch()
    }
  }

  const advance = () => {
    if (!card || isBusy()) return
    if (card.index < card.form.fields.length - 1) go(card.index + 1)
    else void send()
  }

  const render = () => {
    if (!card) return null
    const entry = field()
    const answer = current()
    const total = card.form.fields.length
    const last = card.index === total - 1
    const busy = isBusy() || card.sending
    const recording = isRecording()
    const control = entry.type === "multiselect" ? ui.checkbox : ui.radio

    // The header brings its own padding.
    return ui.col({ w: "full" }, [
      ui.dialogHeader({
        title: entry.description || entry.title || card.form.title,
        ...(total > 1 ? { description: t("question.progress", { index: card.index + 1, total }) } : {}),
      }),
      ui.col({ key: "body", gap: 14, px: 16, pb: 16, w: "full" }, [
        ui.col(
          { key: "options", gap: 10, w: "full" },
          (entry.options || []).map((option) =>
            control({
              key: `option-${card.index}-${option.value}`,
              text: option.label,
              description: option.description || undefined,
              checked: answer.picks.includes(option.value),
              disabled: card.sending,
              onChange: () => pick(option.value),
            }),
          ),
        ),
        ui.field({
          key: "answer",
          editor,
          label: t("question.placeholder"),
          placeholder: t("question.placeholder"),
          multiline: true,
          w: "full",
          readOnly: card.sending,
          onSubmit: advance,
        }),
        ...(card.error ? [ui.text(card.error, { color: "status-danger", wrap: true, w: "full" })] : []),
        ui.row({ key: "footer", gap: 8, align: "center", justify: "between", w: "full" }, [
          ui.button({
            key: "dictate",
            text: recording ? t("pill.stop") : isBusy() ? t("pill.transcribing") : t("pill.idle"),
            icon: "mic",
            variant: recording ? "danger" : "neutral",
            disabled: card.sending || (isBusy() && !recording),
            onPress: () => toggleDictation(),
          }),
          ui.row({ gap: 8, align: "center" }, [
            ...(card.index > 0
              ? [
                  ui.button({
                    key: "back",
                    text: t("question.back"),
                    variant: "ghost",
                    disabled: busy,
                    onPress: () => go(card.index - 1),
                  }),
                ]
              : []),
            ui.button({
              key: "next",
              text: last ? t("question.send") : t("question.next"),
              variant: "primary",
              loading: card.sending || undefined,
              disabled: busy || (last && Object.keys(reply()).length === 0),
              onPress: advance,
            }),
          ]),
        ]),
      ]),
    ])
  }

  ctx.AddDialog({
    id: DIALOG,
    get title() {
      return t("question.title")
    },
    size: "normal",
    render,
    onDismiss: () => {
      if (!card) return
      close()
      onClose()
    },
  })

  return { openPending, isOpen, add, focus: () => editor.Focus() }
}

module.exports = { createAnswerCard }
