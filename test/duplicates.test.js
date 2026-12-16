import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicate } from '../src/main/duplicates.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// Helper to create temp directory and optional file
function mkTempDir() {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dup-test-'));
    return tmpDir;
}

// Clean up temp directories after tests
const tempDirs = [];

function cleanUp() {
    for (const d of tempDirs) {
        try { fs.rmSync(d, {recursive:true, force:true}); } catch(e) {}
    }
}

process.on('exit', cleanUp);
process.on('SIGINT', () => { cleanUp(); process.exit(); });

// Rule 1: running

test('rule 1: running status', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const records = [
        {url:'http://example.com/file', name:null, path:null, total:0, status:'active'}
    ];
    const candidate = {url:'http://example.com/file', name:'file.txt', size:123};
    const res = findDuplicate(candidate, records, dir);
    assert.deepEqual(res, {reason:'running', path:null});
});

// Rule 2: url complete

test('rule 2: url complete exists', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'downloaded');
    fs.writeFileSync(filePath, 'data');
    const records = [
        {url:'http://example.com/file', name:'file.txt', path:filePath, total:0, status:'complete'}
    ];
    const candidate = {url:'http://example.com/file', name:'file.txt', size:123};
    const res = findDuplicate(candidate, records, dir);
    assert.deepEqual(res, {reason:'url', path:filePath});
});

// Rule 3: file exists in target dir

test('rule 3: file exists in target dir with unknown size', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const targetPath = path.join(dir, 'file.txt');
    fs.writeFileSync(targetPath, 'content');
    const candidate = {url:'http://example.com/file', name:'file.txt', size:undefined};
    const res = findDuplicate(candidate, [], dir);
    assert.deepEqual(res, {reason:'file', path:targetPath});
});


test('rule 3: file exists with matching size', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const content = 'abcde';
    const targetPath = path.join(dir, 'file.txt');
    fs.writeFileSync(targetPath, content);
    const candidate = {url:'http://example.com/file', name:'file.txt', size:content.length};
    const res = findDuplicate(candidate, [], dir);
    assert.deepEqual(res, {reason:'file', path:targetPath});
});


test('rule 3: file exists but size mismatch', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const content = 'abcde';
    const targetPath = path.join(dir, 'file.txt');
    fs.writeFileSync(targetPath, content);
    const candidate = {url:'http://example.com/file', name:'file.txt', size:content.length + 1};
    const res = findDuplicate(candidate, [], dir);
    assert.strictEqual(res, null);
});

// Rule 4: downloaded record with same name ignoring case

test('rule 4: downloaded record matches name case-insensitive', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const filePath = path.join(dir, 'downloaded.txt');
    fs.writeFileSync(filePath, 'data');
    const records = [
        {url:'http://example.com/file', name:'downloaded.txt', path:filePath, total:4, status:'complete'}
    ];
    const candidate = {url:'http://example.com/altro', name:'DOWNLOADED.txt', size:4};
    // cartella di destinazione diversa: resta solo il confronto con i download fatti
    const other = mkTempDir();
    tempDirs.push(other);
    const res = findDuplicate(candidate, records, other);
    assert.deepEqual(res, {reason:'downloaded', path:filePath});
});

// Ensure error records are ignored

test('error records are ignored', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const records = [
        {url:'http://example.com/file', name:'file.txt', path:null, total:0, status:'error'}
    ];
    const candidate = {url:'http://example.com/file', name:'file.txt', size:123};
    const res = findDuplicate(candidate, records, dir);
    assert.strictEqual(res, null);
});

// No match returns null

test('no match returns null', () => {
    const dir = mkTempDir();
    tempDirs.push(dir);
    const candidate = {url:'http://example.com/other', name:'other.txt', size:10};
    const res = findDuplicate(candidate, [], dir);
    assert.strictEqual(res, null);
});
