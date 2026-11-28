//! The Rust port of `rust/workloads/search_bench.py`.
//!
//! Replace each `unimplemented!` with the port of the source function. Return `Err` where
//! the source throws or raises: the caller gets an error there too. After changing a
//! signature, run `rust-anything refresh` to regenerate the bindings. `rust-anything diff` checks
//! behavior against what the source recorded.

#![forbid(unsafe_code)]

/// Port of `plan_search` (`rust/workloads/search_bench.py:57`).
pub fn plan_search(query: String, max_subqueries: i64) -> Result<serde_json::Value, String> {
    let _ = (&query, &max_subqueries);
    unimplemented!("port `plan_search` from rust/workloads/search_bench.py")
}

/// Port of `rerank` (`rust/workloads/search_bench.py:68`).
pub fn rerank(
    query: String,
    hits: Vec<serde_json::Value>,
    top_k: i64,
) -> Result<Vec<serde_json::Value>, String> {
    let _ = (&query, &hits, &top_k);
    unimplemented!("port `rerank` from rust/workloads/search_bench.py")
}

/// Port of `validate_citations` (`rust/workloads/search_bench.py:88`).
pub fn validate_citations(
    answer: String,
    sources: Vec<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let _ = (&answer, &sources);
    unimplemented!("port `validate_citations` from rust/workloads/search_bench.py")
}

/// Port of `source_record_create` (`rust/workloads/search_bench.py:94`).
pub fn source_record_create(
    index: i64,
    title: String,
    url: String,
) -> Result<serde_json::Value, String> {
    let _ = (&index, &title, &url);
    unimplemented!("port `source_record_create` from rust/workloads/search_bench.py")
}
