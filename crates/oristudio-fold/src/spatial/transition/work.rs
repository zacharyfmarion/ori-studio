//! How much working out one motion may take.

use super::CutReason;

/// What is left of it, in multiplications or thereabouts. It is counted and
/// not timed, so that a step moves or jumps alike on every machine.
#[derive(Debug)]
pub(super) struct Work {
    left: u64,
}

impl Work {
    pub fn of(most: u64) -> Work {
        Work { left: most }
    }

    /// Takes what a loop within loops costs, one for each of `sizes`. Where
    /// that is more than is left, nothing is left for anything else either.
    pub fn spend(&mut self, sizes: &[usize]) -> Result<(), CutReason> {
        let cost = sizes
            .iter()
            .fold(1_u64, |cost, &size| cost.saturating_mul(size as u64));
        let left = self.left.checked_sub(cost);
        self.left = left.unwrap_or(0);
        left.map(drop).ok_or(CutReason::TooLarge)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_spent_past_the_end_leaves_nothing_for_less() {
        let mut work = Work::of(100);
        assert_eq!(work.spend(&[3, 20]), Ok(()));
        assert_eq!(work.spend(&[40]), Ok(()));
        assert_eq!(work.spend(&[1]), Err(CutReason::TooLarge));
        let mut work = Work::of(100);
        assert_eq!(work.spend(&[usize::MAX; 3]), Err(CutReason::TooLarge));
        assert_eq!(work.spend(&[1]), Err(CutReason::TooLarge));
    }
}
