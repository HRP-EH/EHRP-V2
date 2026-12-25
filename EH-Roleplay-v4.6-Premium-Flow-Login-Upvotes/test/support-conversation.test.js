'use strict';

const assert = require('node:assert/strict');
const { buildContextualFollowUp, isShortFollowUp } = require('../support-conversation');

const site = 'https://eh-roleplay.de';
const appy = 'https://discord.com/channels/1562865721200082955/1563459578148950116';

const appyFollowUp = buildContextualFollowUp('okay und wie', 'team_application', site, appy);
assert.ok(appyFollowUp, 'Appy follow-up should be recognized');
assert.match(appyFollowUp.text, /Appy-Panel/);
assert.equal(appyFollowUp.url, appy);
assert.equal(appyFollowUp.contextIntent, 'team_application');

const submitFollowUp = buildContextualFollowUp('und wie?', 'server_submit', site, appy);
assert.ok(submitFollowUp);
assert.match(submitFollowUp.text, /Server eintragen/);
assert.equal(submitFollowUp.url, `${site}/submit`);

const commentFollowUp = buildContextualFollowUp('wo genau', 'comment_how_general', site, appy);
assert.ok(commentFollowUp);
assert.match(commentFollowUp.text, /Kommentarfeld/);

assert.equal(buildContextualFollowUp('was ist dein lieblingsessen', 'team_application', site, appy), null);
assert.equal(buildContextualFollowUp('okay und wie', null, site, appy), null);
assert.equal(isShortFollowUp('okay und wie?'), true);
assert.equal(isShortFollowUp('was ist ein server?'), false);

console.log('support-conversation tests passed');
