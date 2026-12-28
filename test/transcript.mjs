#!/usr/bin/env node
import assert from "node:assert/strict"
import { test } from "node:test"
import { joinSegments } from "../src/whispercpp/transcript.ts"

test("joins the segments of a sentence into one line", () => {
  assert.equal(
    joinSegments(" If you watch the show, you know sometimes I'm over\n there doing the monologue.\n"),
    "If you watch the show, you know sometimes I'm over there doing the monologue.",
  )
})

test("rejoins a word cut between two segments", () => {
  assert.equal(joinSegments(" Please check the configu\nration file.\n"), "Please check the configuration file.")
})

test("separates sentences that come without a leading space", () => {
  assert.equal(joinSegments(" First one.\nSecond one.\r\n"), "First one. Second one.")
})

test("does not add spaces to languages written without them", () => {
  assert.equal(joinSegments("你好。\n今天天气很好。\n"), "你好。今天天气很好。")
})

test("returns nothing for silence", () => {
  assert.equal(joinSegments("\n \n"), "")
})
