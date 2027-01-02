"""Linux Landlock: the kernel refuses file reads outside an allow-list, native code included.

Parquet and OpenCV open files in C++, where a Python audit hook cannot see them. Standard library
only, because the restriction must be applied before any library starts a thread.
"""

from __future__ import annotations

import ctypes
import os
import struct
from pathlib import Path

_CREATE, _ADD_RULE, _RESTRICT = 444, 445, 446
_EXECUTE, _WRITE_FILE, _READ_FILE, _READ_DIR = 1, 2, 4, 8
_ALL_WRITES_V1 = _WRITE_FILE | sum(1 << bit for bit in range(4, 13))
_REFER, _TRUNCATE = 1 << 13, 1 << 14
_FILE_RIGHTS = _EXECUTE | _WRITE_FILE | _READ_FILE | _TRUNCATE
_NET_TCP = 0b11
_PR_SET_NO_NEW_PRIVS = 38


def abi_version() -> int:
    """0 when the kernel has no Landlock."""
    try:
        libc = ctypes.CDLL(None, use_errno=True)
        found = libc.syscall(_CREATE, None, ctypes.c_size_t(0), ctypes.c_uint32(1))
    except (OSError, AttributeError):
        return 0
    return max(int(found), 0)


def restrict(read: list[Path], write: list[Path]) -> bool:
    """Apply to this process and its children, permanently. False when unsupported."""
    abi = abi_version()
    if abi < 1:
        return False
    libc = ctypes.CDLL(None, use_errno=True)
    writes = _ALL_WRITES_V1 | (_REFER if abi >= 2 else 0) | (_TRUNCATE if abi >= 3 else 0)
    reads = _READ_FILE | _READ_DIR
    packed = (reads | writes, _NET_TCP) if abi >= 4 else (reads | writes,)
    attr = struct.pack("QQ", *packed) if abi >= 4 else struct.pack("Q", *packed)
    ruleset = _call(libc, _CREATE, attr, ctypes.c_size_t(len(attr)), ctypes.c_uint32(0))
    try:
        for paths, rights in ((read, reads), (write, reads | writes)):
            for path in paths:
                _allow(libc, ruleset, path, rights)
        if libc.prctl(_PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
            raise OSError(ctypes.get_errno(), "prctl failed")
        _call(libc, _RESTRICT, ruleset, ctypes.c_uint32(0))
    finally:
        os.close(ruleset)
    return True


def _allow(libc: ctypes.CDLL, ruleset: int, path: Path, rights: int) -> None:
    if not path.exists():
        return
    if not path.is_dir():
        rights &= _FILE_RIGHTS
    handle = os.open(path, os.O_PATH | os.O_CLOEXEC)
    try:
        rule = struct.pack("=Qi", rights, handle)
        _call(libc, _ADD_RULE, ruleset, ctypes.c_int(1), rule, ctypes.c_uint32(0))
    finally:
        os.close(handle)


def _call(libc: ctypes.CDLL, number: int, *args: object) -> int:
    result = libc.syscall(number, *args)
    if result < 0:
        code = ctypes.get_errno()
        raise OSError(code, f"landlock syscall {number}: {os.strerror(code)}")
    return int(result)
