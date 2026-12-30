//! Platform abstraction layer.
//!
//! All operating-system specific behaviour (Windows Win32 calls, `cfg(windows)`
//! / `cfg(unix)` branches, path case-folding rules, recycle bin, PDF printing and
//! process launch helpers) must live inside this module. Business modules call
//! these helpers instead of branching on the target OS themselves.
//!
//! Platform policy: Windows x64 is the officially supported target. Other
//! desktop platforms are "unofficial, community contributions welcome": the
//! non-Windows implementations below keep the crate compilable and return
//! explicit `unsupported` errors for Windows-only features. See
//! `developer-docs/平台支持与平台抽象.md` for the full audit and module ownership list.

pub(crate) mod fs;
pub(crate) mod launch;
pub(crate) mod pdf;
pub(crate) mod process;
pub(crate) mod recycle;

pub(crate) use fs::{
    fold_path_case, path_key, portable_path, replace_file, same_file_identity,
};
